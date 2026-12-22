// Failure injection on the class scan (15 Dec 2026, "Test the full teacher
// flow end to end"). Each scenario breaks one thing the class scan depends on
// -- the AI, the connection, the save, the upload -- and checks what the
// teacher is left with.
//
// Proven when, for every scenario, the teacher sees a message in words (a
// toast or a line on the panel), the scanned pages are still there to grade
// again, the page throws no error, and nothing is charged or saved twice:
// one reservation per Grade, pages handed back when grading did not finish,
// and one save per Confirm tap.
//
// Real screens, real camera code (Chromium's fake camera) and the real grading
// client; only the network is stood in for (demo data, no AI spend). This does
// NOT prove what the server does when OpenAI or Supabase fail -- that half
// needs a real server and a real database; see the thread's report.
//
// SCENARIO=<name> runs one scenario.
import { chromium } from "playwright";
import { chromiumPath } from "./chromium.mjs";
import { readFileSync, mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const HERE = dirname(fileURLToPath(import.meta.url));
const OUT = join(HERE, "out");
mkdirSync(OUT, { recursive: true });
const BASE = process.env.BASE_URL || "http://127.0.0.1:3100";
const json = (body, status = 200) => ({ status, contentType: "application/json", body: JSON.stringify(body) });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const pass = [];
const fail = [];
const check = (c, m) => (c ? pass : fail).push(m);

const browser = await chromium.launch({
  executablePath: chromiumPath(),
  args: ["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream"],
});

/**
 * One scenario: a fresh browser with the demo class, two students scanned in
 * the camera. `net` decides how each endpoint answers; `act` does the rest.
 */
async function scenario(name, net, act) {
  if (process.env.SCENARIO && process.env.SCENARIO !== name) return;
  const w = JSON.parse(readFileSync(join(OUT, "fixture.json"), "utf8"));
  w.classes = w.classes.map((c) => ({ ...c, demo: false }));
  const a = w.assessments.find((x) => x.id === "ela-demo");
  const questionIds = a.questions.filter((q) => !q.excluded).map((q) => q.id);
  const roster = w.students.filter((s) => s.classId === a.classId).map((s) => s.name);
  const log = { uploads: 0, uploadTries: 0, reserves: 0, releases: 0, names: 0, grading: 0, polls: 0, puts: 0, putBodies: [] };
  const remote = { state: null, revision: 0 };
  const graded = (p) => ({
    model: "mock",
    result: {
      groups: p.pageGroups.map((_, k) => ({
        group: k,
        responses: questionIds.map((questionId) => ({ questionId, answer: "demo", verdict: "other", finalAnswer: "demo" })),
      })),
    },
  });
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, permissions: ["camera"] });
  await ctx.route("**/api/workspace", async (r) => {
    if (r.request().method() === "GET")
      return r.fulfill(json({ workspace: w, revision: 7, aiReady: true, authProvider: "supabase", impersonating: null }));
    log.puts++;
    log.putBodies.push(r.request().postData() || "");
    return (net.save || ((r) => r.fulfill(json({ revision: 7 + log.puts }))))(r, log);
  });
  await ctx.route("**/api/quota", (r) => r.fulfill(json({ plan_id: "starter", quota: 500, used: 0, remaining: 500, can_scan: true })));
  await ctx.route("**/api/uploads**", async (r) => {
    if (r.request().method() !== "POST") return r.fulfill(json({}, 404));
    log.uploadTries++;
    if (net.upload) {
      const handled = await net.upload(r, log);
      if (handled) return;
    }
    log.uploads++;
    await sleep(200);
    return r.fulfill(json({ id: "upload-" + log.uploads, name: "page.jpg", size: 90000, mime: "image/jpeg", pages: 1 }));
  });
  await ctx.route("**/api/scans/reserve", (r) => {
    log.reserves++;
    return r.fulfill(json({ charged: 2, alreadyPaid: 0, remaining: 400 }));
  });
  await ctx.route("**/api/scans/release", (r) => {
    log.releases++;
    return r.fulfill(json({ ok: true }));
  });
  await ctx.route("**/api/events", (r) => r.fulfill({ status: 204, body: "" }));
  await ctx.route("**/api/scans/session**", (r) => {
    const m = r.request().method();
    if (m === "GET") return r.fulfill(json(remote));
    if (m === "PUT") {
      remote.state = JSON.parse(r.request().postData() || "{}").state ?? null;
      remote.revision++;
      return r.fulfill(json({ revision: remote.revision, ok: true }));
    }
    remote.state = null;
    remote.revision = 0;
    return r.fulfill(json({ ok: true }));
  });
  await ctx.route("**/api/analyze/*", async (r) => {
    log.polls++;
    if (net.poll) return net.poll(r, log, graded);
    return r.fulfill(json({ error: "no such job" }, 404));
  });
  await ctx.route("**/api/analyze", async (r) => {
    const p = JSON.parse(r.request().postData() || "{}");
    if (p.mode === "name_strip") {
      log.names++;
      // Each pile is one student; the names are the roster's own, read clearly.
      return r.fulfill(json({ model: "mock", result: { pages: p.uploadIds.map((_, i) => ({ page: i, name: roster[log.names - 1] || "", confidence: 95, box: null })) } }));
    }
    if (p.mode === "class_scan") {
      log.grading++;
      if (net.grade) return net.grade(r, log, p, graded);
      return r.fulfill(json(graded(p)));
    }
    return r.fulfill(json({ error: "unexpected mode " + p.mode }, 400));
  });

  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e).slice(0, 200)));
  page.on("console", (m) => m.type() === "error" && !/Failed to load resource|net::ERR/.test(m.text()) && errors.push(m.text().slice(0, 300)));
  // Every toast the teacher was shown, collected as it appears.
  await page.exposeFunction("__toast", (t) => toasts.push(t));
  const toasts = [];
  await page.addInitScript(() => {
    const seen = new WeakSet();
    new MutationObserver(() => {
      for (const el of document.querySelectorAll("[data-sonner-toast]")) {
        if (seen.has(el)) continue;
        seen.add(el);
        setTimeout(() => window.__toast(el.textContent.trim()), 50);
      }
    }).observe(document, { childList: true, subtree: true });
  });
  const shutter = page.locator("button.scan-camera-shutter");
  const shoot = async () => {
    const before = await page.locator(".scan-camera-thumb").count();
    for (let tries = 0; tries < 5; tries++) {
      await shutter.click({ timeout: 20000 });
      const keep = page.getByRole("button", { name: "Keep", exact: true });
      if (await keep.waitFor({ timeout: 1500 }).then(() => true, () => false)) await keep.click();
      const more = await page
        .waitForFunction((b) => document.querySelectorAll(".scan-camera-thumb").length > b, before, { timeout: 4000 })
        .then(() => true, () => false);
      if (more) break;
    }
    await sleep(250);
  };
  const ui = {
    page,
    log,
    remote,
    test: a,
    toasts,
    gradeButton: () => page.locator("button").filter({ hasText: /^Grade \d+ page/ }).first(),
    saveButton: () => page.locator("button").filter({ hasText: /^Confirm & save/ }).first(),
    /**
     * Taps Confirm & save. The demo students already have confirmed grades,
     * so the app first asks whether to replace them (G5): keep them.
     */
    save: async ({ double = false } = {}) => {
      const button = page.locator("button").filter({ hasText: /^Confirm & save/ }).first();
      // A dialog from the last tap is still fading out; its Keep button would
      // be found again and clicked while it detaches.
      await page.waitForFunction(() => !document.querySelector('[role="alertdialog"]'), null, { timeout: 10000 });
      if (double) await button.dblclick();
      else await button.click();
      const keep = page.getByRole("button", { name: "Keep my confirmed grades" });
      if (await keep.waitFor({ timeout: 3000 }).then(() => true, () => false)) {
        if (double) await keep.dblclick();
        else await keep.click();
      }
    },
    /** Waits until a toast matching `re` has been shown; returns its text or "". */
    toast: async (re, ms = 30000) => {
      for (let t = 0; t < ms / 100; t++) {
        const hit = toasts.find((x) => re.test(x));
        if (hit) return hit;
        await sleep(100);
      }
      return "";
    },
    /** The scanned pages are all still on the scan screen, ready to grade. */
    pagesKept: async (n) => {
      const text = await page.locator("main").innerText();
      return new RegExp(`${n} students? · ${n} pages? scanned`).test(text);
    },
    gradeEnabled: () =>
      page.waitForFunction(() => {
        const b = [...document.querySelectorAll("button")].find((x) => /^Grade \d+ page/.test(x.textContent.trim()));
        return b && !b.disabled;
      }, null, { timeout: 30000 }).then(() => true, () => false),
  };
  try {
    await page.goto(`${BASE}/assessments?id=ela-demo&tab=responses`, { waitUntil: "networkidle", timeout: 30000 });
    await page.getByRole("button", { name: /Scan student work/ }).click();
    await page.waitForFunction(() => {
      const b = document.querySelector("button.scan-camera-shutter");
      return b && !b.disabled;
    }, null, { timeout: 30000 });
    const autoBtn = page.locator("button[aria-pressed]", { hasText: "Auto" }).first();
    if ((await autoBtn.getAttribute("aria-pressed")) === "true") await autoBtn.click();
    await shoot();
    for (let n = 1; n < (net.students || 2); n++) {
      await page.getByRole("button", { name: /Next student/ }).click();
      await shoot();
    }
    await page.getByRole("button", { name: /^Finished$/ }).click();
    await act(ui);
    if (process.env.SHOTS) await page.screenshot({ path: join(OUT, `failure-injection-${name.replace(/\W+/g, "-")}.png`), fullPage: true });
    check(errors.length === 0, `${name}: no page errors ${errors.join(" | ")}`);
  } catch (e) {
    fail.push(`${name}: stopped -- ${String(e.message || e).split("\n")[0]}`);
    await page.screenshot({ path: join(OUT, `failure-injection-FAILED-${name.replace(/\W+/g, "-")}.png`) });
  }
  console.log(`-- ${name}: toasts ${JSON.stringify(toasts)} log ${JSON.stringify({ ...log, putBodies: log.putBodies.length })}`);
  await ctx.close();
}

/** Grade, and wait for the matching screen (or give up after `ms`). */
async function gradeToMatching(ui, ms = 40000) {
  if (!(await ui.gradeEnabled())) throw new Error("Grade never became available");
  await ui.gradeButton().click();
  return ui.saveButton().waitFor({ timeout: ms }).then(() => true, () => false);
}

// --- The AI side, as the browser meets it ------------------------------------

await scenario("AI out of credit (503)", {
  grade: (r) => r.fulfill(json({ error: "Grading is unavailable right now: the AI account needs attention. Your pages are saved." }, 503)),
}, async (ui) => {
  const reached = await gradeToMatching(ui, 15000);
  check(!reached, "AI 503: no matching screen appears");
  check(ui.log.grading === 1, `AI 503: asked once, not retried (${ui.log.grading} grading calls)`);
  check(!!(await ui.toast(/AI account needs attention/)), "AI 503: the teacher is told why, in the server's words");
  check(ui.log.releases >= 1, `AI 503: the reserved pages are handed back (${ui.log.releases} release calls)`);
  check(await ui.gradeEnabled(), "AI 503: Grade can be pressed again");
  check(await ui.pagesKept(2), "AI 503: both scanned pages are still there");
});

await scenario("AI fails after the server's own retries (502)", {
  // The server retries the provider itself (lib/ai-retry.ts) before it answers
  // 502, so the browser does not send the batch again: it says so and hands
  // the pages back, and the teacher presses Grade again.
  grade: (r, log, p, graded) =>
    log.grading === 1
      ? r.fulfill(json({ error: "The AI service had a problem reading these pages. Please try again." }, 502))
      : r.fulfill(json(graded(p))),
}, async (ui) => {
  check(!(await gradeToMatching(ui, 15000)), "AI 502: no matching screen on the failed try");
  check(!!(await ui.toast(/had a problem reading these pages/)), "AI 502: the teacher is told, in the server's words");
  check(ui.log.releases >= 1, `AI 502: the reserved pages are handed back (${ui.log.releases})`);
  check(await ui.pagesKept(2), "AI 502: both pages still there");
  const reached = await gradeToMatching(ui);
  check(reached, `AI 502: pressing Grade again reaches the matching screen (${ui.log.grading} grading calls)`);
});

await scenario("Connection drops on every grading request", {
  grade: (r) => r.abort("internetdisconnected"),
}, async (ui) => {
  const reached = await gradeToMatching(ui, 30000);
  check(!reached, "no connection: no matching screen");
  const t = await ui.toast(/connection|offline|couldn.t be scored/i, 40000);
  check(!!t, `no connection: the teacher is told ("${t}")`);
  check(ui.log.releases >= 1, `no connection: the reserved pages are handed back (${ui.log.releases})`);
  check(await ui.pagesKept(2), "no connection: both pages still there");
});

await scenario("AI answers garbage (unknown groups, no answers)", {
  grade: (r) => r.fulfill(json({ model: "mock", result: { groups: [{ group: 7, responses: "nonsense" }, { nope: true }] } })),
}, async (ui) => {
  await gradeToMatching(ui, 30000);
  await sleep(1500);
  check(!!(await ui.toast(/No student work could be identified/)), `garbage: the teacher is told nothing usable came back (${JSON.stringify(ui.toasts)})`);
  check(await ui.pagesKept(2), "garbage: both pages still there");
  check(await ui.gradeEnabled(), "garbage: Grade can be pressed again");
  await ui.page.reload({ waitUntil: "networkidle", timeout: 30000 });
  await sleep(2000);
  check(await ui.pagesKept(2), "garbage: after a reload both pages are still there");
});

await scenario("Signed out mid-grade (401)", {
  grade: (r) => r.fulfill(json({ error: "Your session has expired. Sign in again to continue." }, 401)),
}, async (ui) => {
  const reached = await gradeToMatching(ui, 15000);
  check(!reached, "401: no matching screen");
  check(ui.log.grading === 1, `401: not retried (${ui.log.grading})`);
  check(!!(await ui.toast(/sign in/i)), "401: the teacher is told to sign in");
  check(await ui.pagesKept(2), "401: both pages still there");
});

// --- Background jobs (the production path: POST gives a scan id, then polls) --

await scenario("Background job: polls drop 3 times, then it finishes", {
  grade: (r, log) => r.fulfill(json({ scanId: "job-" + log.grading, status: "analyzing" })),
  poll: (r, log, graded) => {
    if (log.polls <= 3) return r.abort("internetdisconnected");
    const n = Number(r.request().url().split("job-")[1]);
    // The batch the job was started for: 2 students in one batch here.
    return r.fulfill(json({ status: "complete", result: graded({ pageGroups: [[0], [1]].slice(0, n === 1 ? 2 : 1) }).result }));
  },
}, async (ui) => {
  const reached = await gradeToMatching(ui, 60000);
  check(reached, `background: the wait rides out 3 dropped polls and reaches matching (${ui.log.polls} polls)`);
  check(ui.log.grading === 1, `background: the job is not started twice (${ui.log.grading} grading calls)`);
});

await scenario("Background job fails on the AI side", {
  grade: (r, log) => r.fulfill(json({ scanId: "job-" + log.grading, status: "analyzing" })),
  poll: (r) => r.fulfill(json({ status: "failed", error: "The AI service didn't finish this batch. Your pages are saved; try again." })),
}, async (ui) => {
  const reached = await gradeToMatching(ui, 30000);
  check(!reached, "job failed: no matching screen");
  check(!!(await ui.toast(/didn.t finish this batch|couldn.t be scored/i)), "job failed: the teacher is told");
  check(ui.log.releases >= 1, `job failed: the pages are handed back (${ui.log.releases})`);
  check(await ui.pagesKept(2), "job failed: both pages still there");
});

// --- Double taps --------------------------------------------------------------

// The teacher closes everything mid-grade, with three jobs out. The database
// has each one collected (app/api/scans/collect, stood in for here by the poll
// answering for the jobs in `log.ready`), and coming back must pick them all
// up: nothing sent to the AI again, every answer on its own student.
const closed = (act) => {
  const jobs = new Map();
  return [
    {
      students: 8,
      grade: (r, log, p) => {
        const id = "job-" + log.grading;
        jobs.set(id, p.pageGroups.map((g) => g.map((at) => p.uploadIds[at])));
        return r.fulfill(json({ scanId: id, status: "analyzing" }));
      },
      poll: (r, log, graded) => {
        const id = r.request().url().split("/").pop();
        const piles = jobs.get(id);
        if (!piles || !(log.ready === "all" || log.ready?.includes(id))) return r.fulfill(json({ status: "analyzing" }));
        const { result } = graded({ pageGroups: piles });
        // Each answer names the job and the page it was read from.
        result.groups.forEach((g, k) => g.responses.forEach((x) => (x.answer = x.finalAnswer = id + " read " + piles[k].join("+"))));
        return r.fulfill(json({ status: "complete", result }));
      },
    },
    async (ui) => {
      const until = async (f) => {
        for (let t = 0; t < 300; t++) {
          if (f()) return true;
          await sleep(100);
        }
        return false;
      };
      const progress = () => ui.remote.state?.progress;
      const out = () => (progress()?.jobs ?? []).map((j) => `${j.scanId}:${j.groups}`).sort().join(" ");
      const reopen = async (change) => {
        await ui.page.goto("about:blank");
        change?.();
        await ui.page.goto(`${BASE}/assessments?id=ela-demo&tab=responses`, { waitUntil: "domcontentloaded", timeout: 30000 });
      };
      const finished = async (name) => {
        check(await ui.saveButton().waitFor({ timeout: 60000 }).then(() => true, () => false), `${name}: coming back reaches the matching screen`);
        await until(() => ui.remote.state?.groups);
        const groups = ui.remote.state?.groups ?? [];
        const ids = (ui.remote.state?.piles ?? []).flat().map((p) => p.bodyId);
        const own = groups.filter((g) => g.responses.length && g.responses.every((x) => x.answer.endsWith(" read " + g.pageIndexes.map((i) => ids[i]).join("+"))));
        check(groups.length === 8 && own.length === 8, `${name}: every student has the answers read from their own page (${own.length} of ${groups.length})`);
        return groups;
      };
      await ui.gradeEnabled();
      await ui.gradeButton().click();
      await act({ ui, log: ui.log, until, progress, out, reopen, finished });
    },
  ];
};
const ALL_OUT = "job-1:0,1,2 job-2:3,4,5 job-3:6,7";

await scenario("Browser closed with one batch back", ...closed(async ({ log, until, progress, out, reopen, finished }) => {
  log.ready = ["job-2"];
  await until(() => progress()?.graded?.length === 3);
  check(out() === "job-1:0,1,2 job-3:6,7", `one back: the two still out are saved (${out()})`);
  await reopen(() => (log.ready = "all"));
  await finished("one back");
  check(log.grading === 3, `one back: nothing was sent to the AI again (${log.grading} requests in all)`);
}));

await scenario("Browser closed before anything is back, then again while resuming", ...closed(async ({ log, until, progress, out, reopen, finished }) => {
  check(await until(() => out() === ALL_OUT), `closed twice: all three jobs are saved (${out()})`);
  await reopen(() => (log.ready = ["job-2"]));
  await until(() => progress()?.graded?.length === 3);
  check(out() === "job-1:0,1,2 job-3:6,7", `closed twice: the ones it was still waiting on are saved again (${out()})`);
  await reopen(() => (log.ready = "all"));
  await finished("closed twice");
  check(log.grading === 3, `closed twice: nothing was sent to the AI again (${log.grading} requests in all)`);
}));

await scenario("Answer key changed while the browser was closed", ...closed(async ({ ui, log, until, out, reopen, finished }) => {
  await until(() => out() === ALL_OUT);
  await reopen(() => {
    ui.test.questions.find((q) => !q.excluded).answer = "a corrected answer";
    log.ready = "all";
  });
  const groups = await finished("key changed");
  check(groups.every((g) => g.responses.every((x) => !/^job-[123] /.test(x.answer))), "key changed: nothing marked against the old key is used");
  check(!!(await ui.toast(/test has changed/i, 5000)), "key changed: the teacher is told why they are graded again");
}));

// The phone corrected the key and graded; this computer still holds the test as
// it was. Nothing has changed since the grading, so nothing is graded again.
await scenario("Resumed on a device with an older copy of the test", ...closed(async ({ ui, log, until, out, reopen, finished }) => {
  await until(() => out() === ALL_OUT);
  const question = ui.test.questions.find((q) => !q.excluded);
  const now = question.answer;
  let served = 0;
  await ui.page.route("**/api/workspace", async (r) => {
    if (r.request().method() !== "GET") return r.fallback();
    question.answer = served++ ? now : "an older answer";
    await r.fallback();
  });
  await reopen(() => (log.ready = "all"));
  await finished("older copy");
  check(served >= 2, "older copy: the test is loaded again before it is compared");
  check(log.grading === 3, `older copy: nothing was sent to the AI again (${log.grading} requests in all)`);
  check(!ui.toasts.some((t) => /test has changed/i.test(t)), "older copy: no false notice");
}));

await scenario("Grade tapped twice", {}, async (ui) => {
  if (!(await ui.gradeEnabled())) throw new Error("Grade never became available");
  await ui.gradeButton().dblclick();
  await ui.saveButton().waitFor({ timeout: 30000 });
  check(ui.log.reserves === 1, `double tap Grade: one reservation (${ui.log.reserves})`);
  check(ui.log.grading === 1, `double tap Grade: one grading request (${ui.log.grading})`);
});

// --- Saving the grades ----------------------------------------------------------

await scenario("Save fails (503), then the second tap saves", {
  save: (r, log) =>
    log.puts === 1
      ? r.fulfill(json({ error: "We couldn’t complete that request. Your changes haven’t been discarded. Please try again." }, 503))
      : r.fulfill(json({ revision: 7 + log.puts })),
}, async (ui) => {
  check(await gradeToMatching(ui), "save 503: reached matching");
  await ui.save();
  check(!!(await ui.toast(/haven.t been discarded/)), "save 503: the teacher is told it did not save");
  check(await ui.saveButton().isVisible(), "save 503: the matched rows are still there to save");
  await ui.save();
  await ui.saveButton().waitFor({ state: "detached", timeout: 15000 }).catch(() => {});
  check((await ui.saveButton().count()) === 0, `save 503: the second tap saves (${ui.log.puts} saves)`);
  const last = JSON.parse(ui.log.putBodies.at(-1) || "{}");
  const a = last.workspace?.assessments?.find((x) => x.id === "ela-demo");
  check(!!a && a.responses.length > 0, "save 503: the saved workspace carries the test's responses");
});

await scenario("Save loses the connection", {
  save: (r) => r.abort("internetdisconnected"),
}, async (ui) => {
  check(await gradeToMatching(ui), "save offline: reached matching");
  await ui.save();
  const t = await ui.toast(/connection|offline|couldn.t|not saved|try again/i, 15000);
  check(!!t, `save offline: the teacher is told ("${t}")`);
  check(await ui.saveButton().isVisible(), "save offline: the matched rows are still there");
});

await scenario("Save conflicts with another device (409)", {
  save: (r) => r.fulfill(json({ error: "This classroom changed on another device. Reload to see the latest, then try again." }, 409)),
}, async (ui) => {
  check(await gradeToMatching(ui), "save 409: reached matching");
  await ui.save();
  const t = await ui.toast(/changed|another device|reload|try again/i, 15000);
  check(!!t, `save 409: the teacher is told ("${t}")`);
  check(await ui.saveButton().isVisible(), "save 409: the matched rows are still there");
});

await scenario("Confirm & save tapped twice", {
  save: async (r, log) => {
    await sleep(800);
    return r.fulfill(json({ revision: 7 + log.puts }));
  },
}, async (ui) => {
  check(await gradeToMatching(ui), "double save: reached matching");
  await ui.save({ double: true });
  await sleep(2500);
  check(ui.log.puts === 1, `double save: one save (${ui.log.puts})`);
});

// --- Uploads ----------------------------------------------------------------------

await scenario("A photo the server refuses as too large (413)", {
  upload: async (r, log) => {
    if (log.uploadTries > 2) return false;
    await r.fulfill(json({ error: "That photo is too large. Each file must be 4 MB or less." }, 413));
    return true;
  },
}, async (ui) => {
  await ui.page.getByRole("button", { name: /^Retry$/ }).first().waitFor({ timeout: 30000 }).catch(() => {});
  const text = await ui.page.locator("main").innerText();
  const told = ui.toasts.some((t) => /too large|4 MB/i.test(t)) || /too large|4 MB/i.test(text);
  check(told, `413: the teacher is told the photo is too large (${JSON.stringify(ui.toasts)})`);
  check((await ui.page.getByRole("button", { name: /^Retry$/ }).count()) >= 1, "413: the page waits with Retry, not lost");
  // A 4xx is never retried by the client: the two refused files are one page's body and strip, at most.
  check(ui.log.uploadTries - ui.log.uploads <= 2, `413: refused once, not retried (${ui.log.uploadTries - ui.log.uploads} refused tries)`);
});

await browser.close();
for (const m of pass) console.log("PASS", m);
for (const m of fail) console.log("FAIL", m);
console.log(`${pass.length}/${pass.length + fail.length}`);
process.exit(fail.length ? 1 : 0);
