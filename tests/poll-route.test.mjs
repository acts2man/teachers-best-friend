// Collecting a background grading job, end to end through the real route
// (app/api/analyze/[scanId]/route.ts) with a fake OpenAI and a fake database:
// what the teacher is told, what is charged, and what is kept, when the
// provider or the database misbehaves. confirm_pages, release_pages and
// record_scan_usage below follow the SQL on production (read 22 Dec 2026).
import test from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { build } from "esbuild";

const stubs = {
  "@/lib/teacher-server": `
    export { HttpError } from "@/lib/http-error";
    import { HttpError } from "@/lib/http-error";
    export const owningTeacherId = async () => globalThis.__t.user;
    export const aiConfig = async () => ({ key: "test-key" });
    export const readWorkspace = async () => ({ data: globalThis.__t.workspace });
    export const apiError = (e) => Response.json({ error: e.message }, { status: e instanceof HttpError ? e.status : 500 });`,
  "@/lib/supabase/service": `export const createServiceClient = () => globalThis.__t.db;`,
  "@/lib/supabase/server": `export const hasSupabaseConfig = () => true; export const createClient = () => { throw new Error("unused") };`,
  "@/lib/platform-alerts": `export const alertOutOfCredit = async () => {}; export const alertTeacherBurst = async () => {};`,
  "server-only": ``,
};
const bundle = async (entry) => {
const out = await build({
  entryPoints: [entry],
  bundle: true, platform: "node", format: "cjs", write: false, logLevel: "silent",
  plugins: [{
    name: "edges",
    setup(b) {
      b.onResolve({ filter: /.*/ }, (a) => (a.path in stubs ? { path: a.path, namespace: "stub" } : undefined));
      b.onLoad({ filter: /.*/, namespace: "stub" }, (a) => ({ contents: stubs[a.path], loader: "js", resolveDir: path.resolve(".") }));
    },
  }],
});
const mod = { exports: {} };
new Function("module", "exports", "require", out.outputFiles[0].text)(mod, mod.exports, (await import("node:module")).createRequire(path.resolve("x.js")));
return mod.exports;
};
const { GET } = await bundle("app/api/analyze/[scanId]/route.ts");
const { POST } = await bundle("app/api/scans/collect/route.ts");

const uid = (n) => "00000000-0000-4000-8000-00000000000" + n;
const questions = [1, 2].map((n) => ({ id: "q" + n, number: n, prompt: "2+" + n, answer: String(2 + n), standard: "3.OA.A.1", dok: 1, verified: true, excluded: false, points: 1 }));
const answer = (group, text) => ({ group, nameSeen: "Ana", responses: questions.map((q) => ({ questionId: q.id, answer: text, finalAnswer: text, verdict: "match" })) });
const completed = (groups) => ({ status: "completed", output: [{ type: "message", content: [{ type: "output_text", text: typeof groups === "string" ? groups : JSON.stringify({ groups }) }] }], usage: { input_tokens: 100, output_tokens: 50 } });

/** provider: (n) => [status, body] for the nth GET. fail: { table/rpc name: times }. */
function setup({ provider, fail = {}, user = "teacher-1", confirmed = false }) {
  const t = {
    user, deletes: 0, gets: 0, writes: [],
    workspace: { students: [], classes: [], customStandards: [], assessments: [{ id: "a1", title: "T", grade: 3, subject: "Math", framework: "California", questions, responses: [], uploadIds: [], studentUploadIds: {} }] },
    scan: { id: "scan-1", teacher_id: "teacher-1", status: "analyzing", error: null, result: null, provider_response_id: "resp_1", provider_model: "m", completed_at: null,
      params: { mode: "class_scan", uploadIds: [uid(1), uid(2)], pageGroups: [[0], [1]], onlyQuestionIds: [], grade: 3, subject: "Math", framework: "California", assessmentId: "a1" } },
    page: { confirmed, released: false },
    // The background collector's row for this scan (scan_collections).
    ticket: { token: uid(9), used: false },
    // Whether the saved scan in progress waits on this job (scan_still_wanted),
    // and what is kept for it (scan_seen_fits).
    wanted: true, fits: null,
  };
  const failing = (k) => (fail[k] > 0 ? (fail[k]--, { error: { message: "down", code: "08006" } }) : null);
  const query = (table) => {
    const where = {};
    let patch = null;
    const self = {
      select: () => self,
      eq: (k, v) => ((where[k] = v), self),
      update: (p) => ((patch = p), self),
      insert: async () => ({ error: null }),
      limit: async () => ({ data: table === "scan_seen_fits" && t.fits ? [{ fits: t.fits }] : [], error: null }),
      maybeSingle: async () => ({ data: Object.entries(where).every(([k, v]) => t.scan[k] === v) ? structuredClone(t.scan) : null, error: null }),
      then: (ok, no) => {
        const bad = patch && "result" in patch ? failing("result") : null;
        if (!bad && patch && Object.entries(where).every(([k, v]) => t.scan[k] === v)) Object.assign(t.scan, structuredClone(patch));
        return Promise.resolve(bad ?? { error: null }).then(ok, no);
      },
    };
    return self;
  };
  t.db = {
    from: query,
    rpc: async (name, p) => {
      const bad = failing(name);
      if (bad) return bad;
      if (name === "redeem_scan_collection") {
        if (p.p_token !== t.ticket.token || t.ticket.used) return { data: [], error: null };
        t.ticket.used = true;
        return { data: t.wanted && t.scan.status === "analyzing" ? [{ scan_id: "scan-1", teacher_id: "teacher-1" }] : [], error: null };
      }
      if (name === "keep_seen_fits") {
        assert.deepEqual([p.p_teacher, p.p_assessment, p.p_scan], ["teacher-1", "a1", "scan-1"]);
        if (t.wanted) t.fits = structuredClone(p.p_fits);
        return { data: t.wanted, error: null };
      }
      t.writes.push(name);
      if (name === "record_scan_usage") Object.assign(t.scan, { status: p.p_status, error: p.p_error, completed_at: new Date().toISOString() });
      if (name === "confirm_pages" && !t.page.confirmed) t.page = { confirmed: true, released: false };
      if (name === "release_pages" && !t.page.confirmed) t.page.released = true;
      return { data: 1, error: null };
    },
  };
  globalThis.__t = t;
  globalThis.fetch = async (url, init) => {
    if (init?.method === "DELETE") { t.deletes++; return Response.json({}); }
    const [status, body] = provider(++t.gets, t);
    return Response.json(body, { status });
  };
  t.poll = async () => {
    const r = await GET(new Request("http://x/api/analyze/scan-1"), { params: Promise.resolve({ scanId: "scan-1" }) });
    return { http: r.status, ...(await r.json()) };
  };
  t.collect = async (body = { token: t.ticket.token }) => {
    const r = await POST(new Request("http://x/api/scans/collect", { method: "POST", body: JSON.stringify(body) }));
    return { http: r.status, ...(await r.json()) };
  };
  return t;
}
const quiet = (name, fn) => test(name, async (c) => { c.mock.method(console, "error", () => {}); c.mock.method(console, "warn", () => {}); await fn(); });
const answers = (r) => r.result.groups.map((g) => [g.group, g.responses[0].answer]);
const good = [answer(0, "3"), answer(1, "4")];

quiet("a finished job is delivered, charged once, and answered the same however often it is polled", async () => {
  const t = setup({ provider: () => [200, completed(good)] });
  const rs = await Promise.all([t.poll(), t.poll(), t.poll()]);
  for (const r of [...rs, await t.poll()]) {
    assert.equal(r.status, "complete", r.error);
    assert.deepEqual(answers(r), [[0, "3"], [1, "4"]]);
  }
  assert.deepEqual(t.page, { confirmed: true, released: false });
  assert.equal(JSON.stringify(t.scan.result).includes("Ana"), false, "the name read is not stored");
  assert.ok(!t.writes.includes("charge_pages"), "a poll never charges");
});

quiet("still running: nothing is settled", async () => {
  const t = setup({ provider: () => [200, { status: "in_progress" }] });
  assert.equal((await t.poll()).status, "analyzing");
  assert.deepEqual(t.writes, []);
});

for (const [name, provider] of [
  ["failed", () => [200, { status: "failed" }]],
  ["cancelled", () => [200, { status: "cancelled" }]],
  ["cut off at the output limit", () => [200, { status: "incomplete", incomplete_details: { reason: "max_output_tokens" } }]],
  ["finished with no text", () => [200, { status: "completed", output: [] }]],
  ["finished with text that is not the shape asked for", () => [200, completed("I could not read these pages, sorry.")]],
  ["expired (404)", () => [404, { error: { message: "gone" } }]],
])
  quiet(`a job that ${name}: the teacher is told, and the pages are handed back`, async () => {
    const t = setup({ provider });
    const r = await t.poll();
    assert.equal(r.status, "failed");
    assert.ok(r.error.length > 10);
    assert.deepEqual(t.page, { confirmed: false, released: true });
    assert.equal(t.scan.result, null);
    assert.equal((await t.poll()).status, "failed", "and the next poll says the same");
  });

quiet("a failure never hands back pages an earlier grading already delivered", async () => {
  const t = setup({ provider: () => [200, { status: "failed" }], confirmed: true });
  await t.poll();
  assert.deepEqual(t.page, { confirmed: true, released: false });
});

quiet("invented, repeated and out-of-order students in the reply never reach another student", async () => {
  const t = setup({ provider: () => [200, completed([answer(1, "4"), answer(7, "99"), answer(0, "3"), answer(0, "55")])] });
  const r = await t.poll();
  assert.deepEqual(answers(r).sort(), [[0, "3"], [1, "4"]]);
});

quiet("a reply that leaves a student out delivers the ones it has, under their own numbers", async () => {
  const t = setup({ provider: () => [200, completed([answer(1, "4")])] });
  const r = await t.poll();
  assert.equal(r.status, "complete");
  assert.deepEqual(answers(r).filter(([, a]) => a), [[1, "4"]]);
});

quiet("the result cannot be stored: nothing is charged or deleted, and the next poll collects it", async () => {
  const t = setup({ provider: () => [200, completed(good)], fail: { result: 3 } });
  assert.equal((await t.poll()).http, 500);
  assert.equal(t.scan.status, "analyzing");
  assert.equal(t.deletes, 0);
  assert.deepEqual(t.page, { confirmed: false, released: false });
  assert.deepEqual(answers(await t.poll()), [[0, "3"], [1, "4"]]);
});

quiet("stored but never marked complete, then the provider's copy goes: the grading is still delivered", async () => {
  const t = setup({ provider: (n) => (n === 1 ? [200, completed(good)] : [404, {}]), fail: { record_scan_usage: 1 } });
  await t.poll();
  assert.equal(t.scan.status, "analyzing", "the row was left behind");
  const r = await t.poll();
  assert.equal(r.status, "complete");
  assert.deepEqual(answers(r), [[0, "3"], [1, "4"]]);
  assert.equal(t.scan.status, "complete");
  assert.deepEqual(t.page, { confirmed: true, released: false });
});

quiet("a throttled poll settles nothing, so the job is still there to collect", async () => {
  const t = setup({ provider: (n) => (n === 1 ? [400, { error: { message: "odd" } }] : [200, completed(good)]) });
  assert.ok((await t.poll()).http >= 400);
  assert.equal(t.scan.status, "analyzing");
  assert.equal((await t.poll()).status, "complete");
});

quiet("another teacher's job cannot be collected", async () => {
  const t = setup({ provider: () => [200, completed(good)], user: "teacher-2" });
  assert.equal((await t.poll()).http, 404);
  assert.equal(t.gets, 0);
});

// The background collector: every browser is closed, and the database asks the
// app to collect the job (app/api/scans/collect).

const roster = [{ id: "s-ana", classId: "c1", name: "Ana Ruiz" }, { id: "s-ben", classId: "c1", name: "Ben Ode" }, { id: "s-far", classId: "c9", name: "Ana Ruiz" }];
const withRoster = (t) => {
  t.workspace.students = roster;
  t.workspace.assessments[0].classId = "c1";
  return t;
};

quiet("browser closed: the job is collected, charged once, and there when the teacher comes back -- with no second AI call", async () => {
  // The provider's copy is gone by the time the teacher returns.
  const t = withRoster(setup({ provider: (n) => (n === 1 ? [200, completed(good)] : [404, {}]) }));
  assert.deepEqual(await t.collect(), { http: 200, status: "complete" }, "nothing a student wrote is in the reply");
  assert.deepEqual(t.page, { confirmed: true, released: false });
  assert.equal(t.deletes, 1, "the provider's copy is deleted sooner, not later");
  assert.equal(t.writes.filter((w) => w === "confirm_pages").length, 1);
  assert.ok(!t.writes.includes("charge_pages"));
  const r = await t.poll();
  assert.equal(r.status, "complete");
  assert.deepEqual(answers(r), [[0, "3"], [1, "4"]]);
  assert.equal(t.gets, 1, "the provider was asked once in all");
});

quiet("the name check survives a closed browser: which students it could be, never the name", async () => {
  const t = withRoster(setup({ provider: () => [200, completed([answer(0, "3"), { ...answer(1, "4"), nameSeen: "" }])] }));
  await t.collect();
  assert.equal(JSON.stringify([t.scan.result, t.fits]).includes("Ana"), false, "no name is stored");
  assert.equal(JSON.stringify(t.scan.result).includes("s-ana"), false, "and who it could be is not on the 48-hour result");
  const r = await t.poll();
  assert.deepEqual(r.result.groups.map((g) => g.seenFits), [["s-ana"], undefined], "this test's class only");
});

quiet("a request without the database's token collects nothing", async () => {
  const t = setup({ provider: () => [200, completed(good)] });
  for (const body of [null, {}, { token: "x" }, { token: uid(8) }, { scanId: "scan-1" }])
    assert.deepEqual(await t.collect(body), { http: 403, status: "refused" });
  assert.equal(t.gets, 0);
  assert.equal(t.scan.status, "analyzing");
});

quiet("a token works once, and only while the scan in progress still wants the job", async () => {
  const once = setup({ provider: () => [200, { status: "in_progress" }] });
  assert.deepEqual(await once.collect(), { http: 200, status: "analyzing" });
  assert.equal((await once.collect()).http, 403);
  assert.deepEqual(once.writes, [], "still running: nothing is settled");
  const startedOver = setup({ provider: () => [200, completed(good)] });
  startedOver.wanted = false;
  assert.equal((await startedOver.collect()).http, 403);
  assert.deepEqual(startedOver.page, { confirmed: false, released: false }, "work nobody is waiting for is not charged");
});

quiet("the collector and a browser collecting at the same moment deliver one result, charged once", async () => {
  const t = withRoster(setup({ provider: () => [200, completed(good)] }));
  const [c, p] = await Promise.all([t.collect(), t.poll()]);
  assert.equal(c.status, "complete");
  assert.deepEqual(answers(p), [[0, "3"], [1, "4"]]);
  assert.deepEqual(t.page, { confirmed: true, released: false });
});

quiet("the collector cannot store the result: nothing is charged or deleted, and it can try again", async () => {
  for (const fail of [{ result: 3 }, { keep_seen_fits: 1 }]) {
    const t = withRoster(setup({ provider: () => [200, completed(good)], fail }));
    assert.deepEqual(await t.collect(), { http: 500, status: "error" });
    assert.equal(t.scan.status, "analyzing");
    assert.equal(t.scan.result, null);
    assert.equal(t.deletes, 0);
    assert.deepEqual(t.page, { confirmed: false, released: false });
    t.ticket.used = false; // the next minute's request
    assert.equal((await t.collect()).status, "complete");
    assert.deepEqual(t.page, { confirmed: true, released: false });
  }
});

quiet("a job the provider failed is told and handed back, with the browser closed too", async () => {
  const t = setup({ provider: () => [200, { status: "failed" }] });
  assert.deepEqual(await t.collect(), { http: 200, status: "failed" });
  assert.deepEqual(t.page, { confirmed: false, released: true });
  assert.equal((await t.poll()).status, "failed");
});

quiet("started over, or saved, while the provider was answering: not stored, not charged", async () => {
  const t = withRoster(setup({ provider: (n, x) => ((x.wanted = false), [200, completed(good)]) }));
  assert.deepEqual(await t.collect(), { http: 200, status: "analyzing" });
  assert.deepEqual([t.scan.status, t.scan.result, t.fits, t.writes, t.deletes], ["analyzing", null, null, [], 0]);
  assert.deepEqual(t.page, { confirmed: false, released: false });
});

quiet("a browser that finished the job and lost the reply: the next poll still has the name check", async () => {
  const t = withRoster(setup({ provider: () => [200, completed(good)] }));
  await t.poll();
  assert.deepEqual((await t.poll()).result.groups.map((g) => g.seenFits), [["s-ana"], ["s-ana"]]);
  // Not being able to keep it never costs the browser its result.
  const down = withRoster(setup({ provider: () => [200, completed(good)], fail: { keep_seen_fits: 1 } }));
  assert.equal((await down.poll()).status, "complete");
});

quiet("the account is deleted while the job is collected: the work is not written back", async () => {
  const t = withRoster(setup({ provider: (n, x) => ((x.scan.teacher_id = null), [200, completed(good)]) }));
  await t.collect();
  assert.equal(t.scan.result, null);
});
