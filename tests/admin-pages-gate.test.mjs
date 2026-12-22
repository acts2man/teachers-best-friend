// Every admin page checks the administrator itself, before it reads anything.
//
// Each real page is run with a gate that turns the caller away. It must stop
// there, with nothing asked of the database.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { buildSync } from "esbuild";

const ROOT = process.cwd();
const require = createRequire(import.meta.url);

function pages(dir) {
  return fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? pages(path.join(dir, e.name)) : /^page\.(tsx|ts|jsx|js)$/.test(e.name) ? [path.join(dir, e.name)] : [],
  );
}

function load(entry, stubs) {
  const r = buildSync({
    entryPoints: [entry], bundle: true, platform: "node", format: "cjs", write: false, jsx: "automatic",
    absWorkingDir: ROOT, external: Object.keys(stubs), logLevel: "silent",
    alias: { "server-only": path.join(ROOT, "tests/fixtures/empty-module.cjs") },
  });
  const m = { exports: {} };
  new Function("module", "exports", "require", r.outputFiles[0].text)(m, m.exports, (id) => (id in stubs ? stubs[id] : require(id)));
  return m.exports;
}

/** Runs a page with a gate that refuses, and lists what it did before that. */
async function visitRefused(entry) {
  const did = [];
  const reads = new Proxy({}, {
    get: (_, name) => (name === "__esModule" ? true : (...args) => { did.push(`${String(name)}(${args.length})`); return Promise.resolve([]); }),
  });
  const refuse = async () => { did.push("gate"); throw new Error("TURNED AWAY"); };
  const page = load(entry, {
    "@/lib/admin-gate": { requireAdmin: refuse, requireAppManager: refuse, currentIsAppManager: async () => { did.push("read"); return false; }, currentCanGrantAppManager: async () => { did.push("read"); return false; } },
    "@/lib/supabase-admin": reads,
    "@/app/admin/actions": {},
    "@/lib/impersonation-actions": {},
  }).default;
  const props = { params: Promise.resolve({ id: "x" }), searchParams: Promise.resolve({}) };
  await assert.rejects(async () => page(props), /TURNED AWAY/, `${entry} lets the caller in`);
  return did;
}

const PAGES = pages("app/admin");

test("the admin pages are found", () => {
  assert.ok(PAGES.length >= 11, PAGES.join(", "));
  assert.ok(PAGES.includes(path.join("app/admin", "page.tsx")));
});

// Both would run outside the page function that the tests below call. If one is
// ever needed, it has to call the gate too, and this test has to run it.
test("nothing under app/admin reads outside its page function", () => {
  const files = fs.readdirSync(path.join(ROOT, "app/admin"), { recursive: true }).map(String);
  assert.deepEqual(files.filter((f) => /(^|[\\/])route\.[jt]sx?$/.test(f)), []);
  for (const f of files.filter((f) => /\.[jt]sx?$/.test(f)))
    assert.doesNotMatch(fs.readFileSync(path.join(ROOT, "app/admin", f), "utf8"), /generateMetadata|generateStaticParams/, f);
});

for (const page of PAGES)
  test(`${page} turns a non-administrator away before reading anything`, async () => {
    assert.deepEqual(await visitRefused(page), ["gate"]);
  });
