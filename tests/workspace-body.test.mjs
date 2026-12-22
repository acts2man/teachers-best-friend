// A large classroom must go on saving (readiness audit, 22 Dec 2026). The limit
// is now 18 MB unpacked, about 29 such tests for 150 students: further, not gone. Before: the save was refused over 3.5M characters, which
// 150 students reach on their fifth 10-question test, and every save after it
// failed; and one character Postgres cannot store, or one name over its limit,
// failed the whole classroom.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { buildSync } from "esbuild";

const r = buildSync({ entryPoints: ["lib/workspace-body.ts"], bundle: true, platform: "node", format: "cjs", write: false });
const m = { exports: {} };
new Function("module", "exports", "require", r.outputFiles[0].text)(m, m.exports, () => ({}));
const B = m.exports;

/** What the route receives when the browser sends this save. */
const send = async (workspace, revision) => {
  const { headers, body } = await B.packWorkspaceSave(workspace, revision);
  return new Request("http://localhost/api/workspace", { method: "PUT", headers, body });
};

const id = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const classroom = (students, tests, questions = 10) => ({
  classes: [{ id: "c", name: "Class" }],
  students: Array.from({ length: students }, (_, s) => ({ id: id(s), classId: "c", name: "Student " + s })),
  assessments: Array.from({ length: tests }, (_, t) => ({
    id: "t" + t,
    title: "Test " + t,
    responses: Array.from({ length: students * questions }, (_, i) => ({
      id: crypto.randomUUID(), studentId: id(Math.floor(i / questions)), questionId: `t${t}-q${i % questions}`,
      answer: "6 x 7 = 42 because six sevens", correct: true, match: 100, misconception: "", confidence: 93, verified: true,
      finalAnswer: "42", answerRegion: { uploadId: id(i), x: 0.1123, y: 0.2234, width: 0.5123, height: 0.0812 },
    })),
  })),
  sharedStandards: [{ code: "SHARED" }],
});

test("150 students and 20 ten-question tests travel in under the host's 4.5 MB, and arrive intact", async () => {
  const w = classroom(150, 20);
  const request = await send(w, 7);
  assert.equal(request.headers.get(B.PACKED_HEADER), "gzip");
  const size = (await request.clone().arrayBuffer()).byteLength;
  assert.ok(size < 4_500_000, `packed to ${size} bytes`);
  const text = await B.readWorkspaceSave(request);
  assert.ok(text.length > 3_500_000, "bigger than the old limit, or this proves nothing");
  const { sharedStandards, ...sent } = w;
  assert.ok(sharedStandards.length);
  assert.deepEqual(B.parseWorkspaceSave(text), { workspace: sent, revision: 7 });
});

test("a small classroom is still sent as plain JSON, without the server's own standards", async () => {
  const request = await send(classroom(2, 1), 1);
  assert.equal(request.headers.get("content-type"), "application/json");
  assert.equal(request.headers.get(B.PACKED_HEADER), null);
  const body = JSON.parse(await request.text());
  assert.equal(body.revision, 1);
  assert.equal("sharedStandards" in body.workspace, false);
});

test("letters outside plain English survive being cut into pieces on the way", async () => {
  const w = { classes: [], students: [], assessments: [], note: "Ñandú 数学 😀".repeat(60_000) };
  assert.equal(B.parseWorkspaceSave(await B.readWorkspaceSave(await send(w, 0))).workspace.note, w.note);
});

test("the limit is on the unpacked size, so a small request cannot expand without end", async () => {
  const bomb = await new Response(new Blob(["0".repeat(B.MAX_WORKSPACE_BYTES + 1)]).stream().pipeThrough(new CompressionStream("gzip"))).arrayBuffer();
  assert.ok(bomb.byteLength < 100_000);
  const headers = { [B.PACKED_HEADER]: "gzip" };
  assert.equal(await B.readWorkspaceSave(new Request("http://localhost/", { method: "PUT", headers, body: bomb })), null);
  await assert.rejects(B.readWorkspaceSave(new Request("http://localhost/", { method: "PUT", headers, body: "not gzip" })));
});

test("a character the database cannot store is removed, and nothing else is", () => {
  const input = { a: "4\u00002", b: "half \ud83d emoji", c: "whole 😀 emoji", d: "\udc00x", e: "a literal \\u0000 a teacher typed", n: 1, z: null };
  assert.deepEqual(B.parseWorkspaceSave(JSON.stringify(input)), { a: "42", b: "half  emoji", c: "whole 😀 emoji", d: "x", e: input.e, n: 1, z: null });
});

test("names and titles are cut to what the database accepts, in whole characters", () => {
  const w = { classes: [{ name: "c".repeat(121) }], students: [{ name: "😀".repeat(61) }, { name: "Short" }], assessments: [{ title: "t".repeat(201) }, {}] };
  B.clampNames(w);
  assert.equal(w.classes[0].name.length, 120);
  assert.equal(w.students[0].name, "😀".repeat(60));
  assert.equal(w.students[1].name, "Short");
  assert.equal(w.assessments[0].title.length, 200);
  // The limits are the database's own.
  const sql = readFileSync("supabase/migrations/20260909173103_tbf_03_classes_students_groups_assessments.sql", "utf8");
  assert.match(sql, /char_length\(display_label\) between 1 and 60/);
  assert.match(sql, /char_length\(name\) between 1 and 120/);
});

test("both saves in the app and the route use it", () => {
  const app = readFileSync("components/teacher-app.tsx", "utf8");
  assert.equal(app.match(/await packWorkspaceSave\(next, (?:revision|sendRevision)\)/g)?.length, 2);
  assert.doesNotMatch(app, /JSON\.stringify\(\{ workspace: next/);
  const route = readFileSync("app/api/workspace/route.ts", "utf8");
  for (const call of ["readWorkspaceSave(request)", "parseWorkspaceSave(text)", "clampNames(workspace)"]) assert.ok(route.includes(call), call);
});
