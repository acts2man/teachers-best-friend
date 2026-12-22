import { clampText } from "./workspace-body";
import type { Assessment, Classroom, Workspace } from "./teacher-types";

// An assessment belongs to the class it was created in and can be shared with
// other classes. Questions and the answer key are shared; each class's student
// work stays with that class's students.
export function assessmentClassIds(a: Pick<Assessment, "classId" | "classIds">) {
  return [...new Set([a.classId, ...(a.classIds || [])])];
}

export function assessmentInClass(
  a: Pick<Assessment, "classId" | "classIds">,
  classId: string,
) {
  return assessmentClassIds(a).includes(classId);
}

export function classesFor(w: Pick<Workspace, "classes">, a: Assessment) {
  const ids = assessmentClassIds(a);
  return w.classes.filter((c) => ids.includes(c.id));
}

export function classSummary(
  w: Pick<Workspace, "students" | "assessments" | "lessons">,
  c: Classroom,
) {
  return {
    students: w.students.filter((s) => s.classId === c.id).length,
    assessments: w.assessments.filter((a) => assessmentInClass(a, c.id)).length,
    lessons: w.lessons.filter((l) => l.classId === c.id).length,
  };
}

// Jr, Sr and the regnal numbers are not a family name, and taking their
// initial gives a class full of "John J." and "Marcus I."
//
// Deliberately no bare "V": a last initial genuinely is one letter, so "Maria
// V." -- a name this app writes itself -- would lose its surname entirely and
// come back as "Maria". The fifth of his name is rarer than that mistake.
const NAME_SUFFIXES = new Set(["jr", "sr", "ii", "iii", "iv"]);

/**
 * Whether a token is a generational suffix rather than a family name.
 *
 * Exported because the class-scan matcher has to read a name the same way the
 * shortener wrote it. If the roster says "John S." because the shortener
 * dropped the Jr., and the matcher then treats the Jr. on the page as his
 * surname, the two disagree about who he is and his test lands nowhere.
 */
export const isNameSuffix = (token: string) =>
  NAME_SUFFIXES.has(token.toLowerCase().replace(/[.,]/g, ""));

const isSuffix = isNameSuffix;

/**
 * The given name and the family name, however the roster wrote them.
 *
 * Handles "Last, First" (one comma, the form school systems export) and
 * trailing suffixes. Exported because the importer needs the same reading the
 * shortener uses -- two different answers to "which word is the surname" is how
 * a review list and a saved record end up disagreeing.
 */
export function nameParts(name: string): { first: string; last: string } {
  const trimmed = name.trim();
  const comma = trimmed.indexOf(",");
  if (comma !== -1 && trimmed.indexOf(",", comma + 1) === -1) {
    const last = trimmed.slice(0, comma).trim();
    const first = trimmed.slice(comma + 1).trim();
    if (last && first) return { first, last: dropSuffix(last) };
  }
  const parts = trimmed.split(/\s+/).filter(Boolean);
  if (parts.length < 2) return { first: parts[0] || "", last: "" };
  let end = parts.length - 1;
  while (end > 0 && isSuffix(parts[end])) end -= 1;
  // The first token only, which is what this has always done: middle names are
  // not part of a "first name and last initial" alias.
  return { first: parts[0], last: end > 0 ? parts[end] : "" };
}

function dropSuffix(value: string): string {
  const parts = value.split(/\s+/).filter(Boolean);
  let end = parts.length - 1;
  while (end > 0 && isSuffix(parts[end])) end -= 1;
  return parts.slice(0, end + 1).join(" ");
}

// Turn a printed roster into short, privacy-friendly aliases when asked.
export function shortenName(name: string) {
  const { first, last } = nameParts(name);
  if (!last) return first;
  return first + " " + last.charAt(0).toUpperCase() + ".";
}

/**
 * Roster order, the way a grade book runs: by last name, then first name.
 *
 * Sorts on the family name (the last token, per nameParts -- names are stored
 * "First L.", so that token is the last initial), falling back to the given
 * name when there is no last part. Case and accents are ignored, so "Álvarez"
 * and "alvarez" sort together and next to each other.
 */
export function compareByLastName(a: string, b: string): number {
  const fold = (s: string) =>
    s
      .normalize("NFD")
      .replace(/[̀-ͯ]/g, "")
      .toLowerCase()
      .trim();
  const pa = nameParts(a);
  const pb = nameParts(b);
  const lastA = fold(pa.last || pa.first);
  const lastB = fold(pb.last || pb.first);
  if (lastA !== lastB) return lastA < lastB ? -1 : 1;
  const firstA = fold(pa.first);
  const firstB = fold(pb.first);
  if (firstA !== firstB) return firstA < firstB ? -1 : 1;
  return 0;
}

/** A name to be saved, with the roster's own columns when we have them. */
export type NameToSave = { name: string; first?: string; last?: string };

/** Case, spacing and punctuation ignored. The identity two names share or do not. */
export function nameKey(name: string): string {
  return name.toLowerCase().replace(/[.\u2019']/g, "").replace(/\s+/g, " ").trim();
}

const capitalize = (value: string) =>
  value.charAt(0).toUpperCase() + value.slice(1);

/**
 * Short names for a whole class at once, so no two students get the same one.
 *
 * "First name and last initial" is a privacy default, not an identity. Maria
 * Garcia, Maria Gonzalez and Maria Guzman all shorten to "Maria G." -- and the
 * importer, which deduplicated on the shortened form, silently dropped two of
 * the three children. It also made them indistinguishable to the name-strip
 * step of a class scan, which is a graded page landing on the wrong student.
 *
 * So the last name is extended one letter at a time until the group is
 * distinct: Maria Ga., Maria Go., Maria Gu. The whole group moves together
 * rather than only the ones that clashed, because "Maria G." next to "Maria
 * Go." reads as a mistake.
 *
 * True namesakes -- same first name, same surname, two different children --
 * cannot be told apart by any amount of letters, so they are numbered rather
 * than merged. A number is ugly; losing a child off the roster is worse.
 *
 * `existing` is what the class already has. Those are never rewritten: a
 * student who has been "Maria G." all term stays "Maria G.", and the import
 * works around her.
 */
export function assignShortNames(
  incoming: NameToSave[],
  existing: string[] = [],
): string[] {
  const taken = new Set(existing.map(nameKey));
  const out: string[] = new Array(incoming.length).fill("");

  const parts = incoming.map((item) => {
    if (item.first || item.last)
      return { first: (item.first ?? "").trim(), last: (item.last ?? "").trim() };
    return nameParts(item.name);
  });

  // Group by given name: only students sharing one can collide.
  const groups = new Map<string, number[]>();
  parts.forEach((p, i) => {
    const key = nameKey(p.first);
    groups.set(key, [...(groups.get(key) ?? []), i]);
  });

  const alias = (first: string, last: string, letters: number) => {
    if (!last) return first;
    if (letters >= last.length) return (first + " " + last).trim();
    return first + " " + capitalize(last.slice(0, letters)) + ".";
  };

  for (const members of groups.values()) {
    const longest = Math.max(...members.map((i) => parts[i].last.length), 1);
    // The shortest alias length at which this group is distinct from itself
    // AND from everyone already in the class.
    let letters = longest;
    for (let n = 1; n <= longest; n += 1) {
      const seen = new Set<string>();
      let clash = false;
      for (const i of members) {
        const key = nameKey(alias(parts[i].first, parts[i].last, n));
        if (seen.has(key) || taken.has(key)) {
          clash = true;
          break;
        }
        seen.add(key);
      }
      if (!clash) {
        letters = n;
        break;
      }
    }
    for (const i of members) {
      const base = alias(parts[i].first, parts[i].last, letters);
      let candidate = base;
      let suffix = 2;
      // Namesakes, or a clash with a student already enrolled.
      while (taken.has(nameKey(candidate))) {
        candidate = `${base} ${suffix}`;
        suffix += 1;
      }
      taken.add(nameKey(candidate));
      out[i] = candidate;
    }
  }
  return out;
}

/**
 * The save path's guard: names that are already final, made distinct.
 *
 * Deliberately does NOT shorten. By the time a name reaches the save it has
 * been through the review list and may already be "Maria Ga." -- re-running
 * the shortener on that would turn it back into "Maria G." and undo the very
 * thing this change is for. It only appends a number when the name is already
 * taken, which is what a second tab or a stale review list can produce.
 */
export function ensureDistinctNames(names: string[], existing: string[] = []): string[] {
  const taken = new Set(existing.map(nameKey));
  return names.map((name) => {
    let candidate = name.trim();
    let suffix = 2;
    while (candidate && taken.has(nameKey(candidate))) {
      candidate = `${name.trim()} ${suffix}`;
      suffix += 1;
    }
    taken.add(nameKey(candidate));
    return candidate;
  });
}

// Fallback for typed PDF rosters when the AI reader is not connected: keep
// lines that look like names and drop headers, numbers, and emails.
//
// Returns everything it found. It used to end `.slice(0, 60)`, so a roster of
// 64 children handed back 60 and said nothing -- four names simply were not
// there, and nobody could tell that from looking. Whatever comes back goes
// into the review list, where the teacher sees the count and is told plainly
// if it is more than one add can carry.
export function namesFromText(text: string) {
  const seen = new Set<string>();
  const names: string[] = [];
  for (const raw of text.split(/\n|;|\t/)) {
    const line = raw.replace(/^\s*\d+[.)]?\s*/, "").trim();
    if (!line || line.length > 60) continue;
    if (/@|\d{3,}|^(name|student|students|roster|period|grade|teacher|class)s?\b/i.test(line))
      continue;
    if (!/^[A-Za-zÀ-ÿ'’.\-]+(,?\s+[A-Za-zÀ-ÿ'’.\-]+){1,3}$/.test(line)) continue;
    const key = line.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    names.push(line);
  }
  return names;
}

/** The longest name a student can have: the database refuses more
 * (students_display_label_check), which used to fail the whole save. */
export const STUDENT_NAME_MAX = 60;

/**
 * Gives one student a new name -- the fix for a typo in a roster.
 *
 * Everything else about the student stays: the id is what their graded
 * answers, scanned pages, evidence and groups point at, so all of it follows
 * the new name without being touched.
 *
 * Refuses a blank name, and a name another student in the same class already
 * has (compared the way the roster review compares them, `nameKey`). Two
 * students under one name is what a scanned page's name is matched against,
 * so it would leave a graded page with no way to tell which of them it
 * belongs to -- the reason adding students numbers a repeated name instead.
 * Here the teacher chose the name, so it is refused with a sentence rather
 * than silently numbered. Pure; the caller persists the result.
 */
export function renameStudent(
  w: Workspace,
  studentId: string,
  name: string,
): { ok: true; workspace: Workspace; name: string } | { ok: false; error: string } {
  const student = w.students.find((s) => s.id === studentId);
  if (!student) return { ok: false, error: "That student is no longer on the roster." };
  const next = clampText(name.trim().replace(/\s+/g, " "), STUDENT_NAME_MAX).trim();
  if (!next) return { ok: false, error: "Type the student’s name." };
  const clash = w.students.find(
    (s) => s.id !== studentId && s.classId === student.classId && nameKey(s.name) === nameKey(next),
  );
  if (clash)
    return {
      ok: false,
      error: `${clash.name} is already in this class. Use a different name, such as adding a last initial.`,
    };
  return {
    ok: true,
    name: next,
    workspace: {
      ...w,
      students: w.students.map((s) => (s.id === studentId ? { ...s, name: next } : s)),
    },
  };
}

/**
 * Whether a test's blank pages may sit in `uploadIds` unlabelled, so that a
 * student's page with the same bytes (one upload per content hash) could BE
 * the blank test -- in which case no student page may be unlinked from
 * `uploadIds` (it waits for the retention purge instead).
 *
 * In all the code since it was imported to this repo (#154, 14 Oct 2026) every read of a blank test records its pages in
 * `assignmentUploadIds`; the answer key's in `answerKeyUploadIds`; every
 * student path in `studentUploadIds`. So a test made after that with no
 * assignment pages HAS no blank test (a writing test, a typed key). Only a
 * test made before it can hide one. Note the database returns a missing list
 * as `[]` (get_workspace_json coalesces it), never undefined, so `[]` alone
 * cannot mark an old test: that check never fired on real data, and the
 * `!length` check that replaced it treated every writing test as old and
 * deleted none of its essays (reviews of #235). A test with no `createdAt`
 * counts as old.
 */
export const ASSIGNMENT_PAGES_RECORDED_SINCE = "2026-10-15";
export function blankMayHideInUploadIds(
  a: Pick<Assessment, "assignmentUploadIds" | "createdAt">,
): boolean {
  if (a.assignmentUploadIds?.length) return false;
  return !(a.createdAt && a.createdAt >= ASSIGNMENT_PAGES_RECORDED_SINCE);
}

/**
 * Takes one student off a roster: the record itself, their graded responses on
 * every assessment, the scanned pages linked to them, and their place in any
 * group.
 *
 * There was no way to do this at all until a pilot teacher asked. It matters
 * more since scanning a stack started creating students from names it could not
 * match to the roster -- a misread name makes a student who never existed, and
 * without this they were permanent. Pure; the caller persists the result.
 */
export function removeStudent(w: Workspace, studentId: string): Workspace {
  return removeStudentAndPages(w, studentId).workspace;
}

/**
 * removeStudent, plus the upload ids the caller must then delete from storage.
 *
 * The delete dialog tells the teacher the student's "scanned pages go with
 * them". They did not: the pages were unlinked from `studentUploadIds` only,
 * while a class scan, the one-student scan and the writing upload also list
 * each student's pages in the test's `uploadIds` -- so the test kept naming
 * them, `uploadsNoLongerUsed` never returned them, and nothing deleted them
 * (the same under-delete #228/#229 fixed for removing a class). Now they are
 * unlinked there too, and returned for deletion when nothing else uses them.
 *
 * The same bytes are one upload, so the student's page can also be another
 * student's page, the blank test, a key page or a remaining answer's crop:
 * those stay linked and are never deleted. On a test made before assignment
 * pages were recorded (blankMayHideInUploadIds), its blank pages may sit only
 * in `uploadIds`, mixed with the students' pages: nothing is unlinked there,
 * and those pages wait for the retention purge.
 */
export function removeStudentAndPages(w: Workspace, studentId: string) {
  const pages = new Set<string>();
  const assessments = w.assessments.map((a): Assessment => {
    const mine = a.studentUploadIds?.[studentId];
    const inPile = a.studentOrder?.includes(studentId);
    if (!mine && !inPile && !a.responses.some((r) => r.studentId === studentId)) return a;
    for (const u of mine || []) pages.add(u);
    const studentUploadIds = Object.fromEntries(
      Object.entries(a.studentUploadIds || {}).filter(([id]) => id !== studentId),
    );
    const responses = a.responses.filter((r) => r.studentId !== studentId);
    const kept = new Set<string>([
      ...Object.values(studentUploadIds).flatMap((list) => list || []),
      ...(a.assignmentUploadIds || []),
      ...(a.answerKeyUploadIds || []),
      ...responses.flatMap((r) => (r.answerRegion?.uploadId ? [r.answerRegion.uploadId] : [])),
    ]);
    const legacy = blankMayHideInUploadIds(a);
    const unlinked = new Set(legacy ? [] : (mine || []).filter((u) => !kept.has(u)));
    return {
      ...a,
      responses,
      uploadIds: (a.uploadIds || []).filter((u) => !unlinked.has(u)),
      studentUploadIds,
      ...(a.studentOrder ? { studentOrder: a.studentOrder.filter((id) => id !== studentId) } : {}),
    };
  });
  const workspace: Workspace = {
    ...w,
    students: w.students.filter((s) => s.id !== studentId),
    assessments,
    groups: (w.groups || []).map((g) =>
      g.studentIds?.includes(studentId)
        ? { ...g, studentIds: g.studentIds.filter((id) => id !== studentId) }
        : g,
    ),
  };
  return { workspace, uploadIds: uploadsNoLongerUsed(workspace, pages) };
}

/**
 * Everything a teacher needs gone when they clear a class back to empty: the
 * students, their graded answers, their evidence, and the scanned pages of
 * their work. The class itself and the teacher's own assessments, questions and
 * answer keys stay, so the next roster has something to be tested against.
 *
 * Returns the workspace alongside the upload ids the caller still has to delete
 * from storage -- unlinking a photograph is not the same as deleting it, and a
 * teacher clearing a roster means the second one.
 */
export function clearClassStudents(w: Workspace, classId: string) {
  const leaving = w.students.filter((s) => s.classId === classId);
  const ids = new Set(leaving.map((s) => s.id));
  const uploadIds = new Set<string>();
  const assessments = w.assessments.map((a) => {
    const byStudent = a.studentUploadIds || {};
    const keptStudentUploads: Record<string, string[]> = {};
    for (const [studentId, pages] of Object.entries(byStudent)) {
      if (ids.has(studentId)) for (const page of pages || []) uploadIds.add(page);
      else keptStudentUploads[studentId] = pages || [];
    }
    return {
      ...a,
      responses: a.responses.filter((r) => !ids.has(r.studentId)),
      studentUploadIds: keptStudentUploads,
      uploadIds: a.uploadIds.filter((id) => !uploadIds.has(id)),
    };
  });
  const workspace: Workspace = {
    ...w,
    students: w.students.filter((s) => !ids.has(s.id)),
    assessments,
    groups: (w.groups || []).map((g) =>
      g.studentIds?.some((id) => ids.has(id))
        ? { ...g, studentIds: g.studentIds.filter((id) => !ids.has(id)) }
        : g,
    ),
  };
  return {
    workspace,
    // Not a page another student or test still uses (the same bytes are one
    // upload).
    uploadIds: uploadsNoLongerUsed(workspace, uploadIds),
    studentCount: leaving.length,
  };
}

/**
 * Of these upload ids, the ones nothing left in the workspace still uses: no
 * assessment's pages, answer key or student work, and no resource. Since one
 * live upload row is kept per teacher per content hash (20261027214638), the
 * same bytes uploaded to two tests are ONE upload -- so deleting the first
 * test must not delete the page the second still shows.
 */
export function uploadsNoLongerUsed(
  w: Workspace,
  ids: Iterable<string>,
  /** Ids also in use that the workspace does not hold yet -- a test still
   * being set up, whose pages are on screen but not saved. */
  alsoInUse: Iterable<string> = [],
): string[] {
  const used = new Set<string>(alsoInUse);
  for (const a of w.assessments) {
    for (const id of a.uploadIds || []) used.add(id);
    for (const id of a.assignmentUploadIds || []) used.add(id);
    for (const id of a.answerKeyUploadIds || []) used.add(id);
    for (const pages of Object.values(a.studentUploadIds || {}))
      for (const id of pages || []) used.add(id);
    // An answer's crop points at the page it was read from.
    for (const r of a.responses || []) if (r.answerRegion?.uploadId) used.add(r.answerRegion.uploadId);
  }
  for (const r of w.resources || []) if (r.uploadId) used.add(r.uploadId);
  return [...new Set(ids)].filter((id) => !used.has(id));
}

/**
 * "Remove from this class" (review of #202): on a test used by more than one
 * class, take it out of one class and keep it -- and every other class's
 * work -- for the rest. Only that class's students lose their answers, their
 * scanned pages, their place in the pile and the evidence the test gave them;
 * the questions and key stay. Those pages are unlinked from `uploadIds` too,
 * where a class scan also lists them (else nothing was ever deleted). If it is
 * the class the test was made in, the next class it is used in becomes its home. Null when the test is in only
 * this class (that is Delete) or not in it at all. Returns the upload ids the
 * caller must delete from storage: only pages nothing else uses.
 */
export function removeFromClass(w: Workspace, assessmentId: string, classId: string) {
  const a = w.assessments.find((x) => x.id === assessmentId);
  if (!a || !assessmentInClass(a, classId)) return null;
  const rest = assessmentClassIds(a).filter((id) => id !== classId);
  if (!rest.length) return null;
  const leaving = new Set(w.students.filter((s) => s.classId === classId).map((s) => s.id));
  const pages = new Set<string>();
  const studentUploadIds: Record<string, string[]> = {};
  for (const [id, list] of Object.entries(a.studentUploadIds || {})) {
    if (leaving.has(id)) for (const u of list || []) pages.add(u);
    else studentUploadIds[id] = list;
  }
  const responses = a.responses.filter((r) => !leaving.has(r.studentId));
  // A class scan (and the one-student scan and writing upload) also lists each
  // student's pages in uploadIds. Unlink the leaving students' pages there too,
  // or the test keeps naming them and none is ever deleted. The same bytes are
  // one upload, so a leaving student's page can also be a staying student's
  // page, the blank test, a key page or a remaining answer's crop: those stay
  // linked (and so are never deleted).
  const kept = new Set<string>([
    ...Object.values(studentUploadIds).flatMap((list) => list || []),
    ...(a.assignmentUploadIds || []),
    ...(a.answerKeyUploadIds || []),
    ...responses.flatMap((r) => (r.answerRegion?.uploadId ? [r.answerRegion.uploadId] : [])),
  ]);
  // A test made before 13 Oct 2026 has no assignmentUploadIds: its blank pages
  // sit only in uploadIds, mixed with the students' pages, and a leaving
  // student's page with the blank's bytes cannot be told from the blank. Unlink
  // nothing there (the old behaviour: those pages wait for the retention
  // purge) rather than risk deleting the blank test. Which tests those are:
  // blankMayHideInUploadIds (reviews of #235).
  const legacy = blankMayHideInUploadIds(a);
  const unlinked = new Set(legacy ? [] : [...pages].filter((u) => !kept.has(u)));
  const next: Assessment = {
    ...a,
    classId: rest[0],
    classIds: rest.slice(1),
    responses,
    uploadIds: (a.uploadIds || []).filter((u) => !unlinked.has(u)),
    ...(a.studentUploadIds ? { studentUploadIds } : {}),
    ...(a.studentOrder ? { studentOrder: a.studentOrder.filter((id) => !leaving.has(id)) } : {}),
  };
  const workspace: Workspace = {
    ...w,
    assessments: w.assessments.map((x) => (x.id === a.id ? next : x)),
    students: w.students.map((s) =>
      leaving.has(s.id) && s.evidence.some((e) => e.assessmentId === a.id)
        ? { ...s, evidence: s.evidence.filter((e) => e.assessmentId !== a.id) }
        : s,
    ),
  };
  return {
    workspace,
    uploadIds: uploadsNoLongerUsed(workspace, pages),
    answersRemoved: a.responses.length - next.responses.length,
  };
}

/**
 * Everything that goes when a teacher deletes a whole class (issue #146): its
 * students, lessons, groups and resources, every test used only by this class
 * (with all of its pages: blank test, answer key, students' work), and -- on a
 * test it shares with another class -- only this class's students' answers,
 * scanned pages and place in the pile. A shared test, its questions, its key
 * and every other class's work stay; if it was made in this class, the next
 * class it is used in becomes its home. A removed student's work on any other
 * test goes the same way. A page another student still lists, or that may be
 * the blank test (a test with no assignment pages keeps its blank test in
 * uploadIds), is never deleted (independent review of #228).
 *
 * Returns the workspace, the upload ids the caller must delete from storage
 * (only pages nothing left in the workspace still uses), and the ids of the
 * tests that left with the class, whose scans in progress the caller clears.
 * Null when the class does not exist or is the teacher's last one.
 *
 * Pure; the caller persists the workspace and then deletes the upload ids.
 */
export function removeClass(w: Workspace, classId: string) {
  if (!w.classes.some((c) => c.id === classId) || w.classes.length < 2) return null;
  const remaining = w.classes.filter((c) => c.id !== classId);
  const leaving = new Set(w.students.filter((s) => s.classId === classId).map((s) => s.id));
  const pages = new Set<string>();
  const deletedAssessmentIds: string[] = [];
  const assessments: Assessment[] = [];
  const stays = new Set(remaining.map((c) => c.id));
  for (const a of w.assessments) {
    const inClass = assessmentInClass(a, classId);
    // Only classes that still exist count: a test whose other "class" is gone
    // already would otherwise move somewhere no teacher can see it.
    const rest = assessmentClassIds(a).filter((id) => id !== classId && stays.has(id));
    if (inClass && !rest.length) {
      // Used only by this class: it goes, with every page it holds.
      deletedAssessmentIds.push(a.id);
      for (const id of a.uploadIds || []) pages.add(id);
      for (const id of a.assignmentUploadIds || []) pages.add(id);
      for (const id of a.answerKeyUploadIds || []) pages.add(id);
      for (const list of Object.values(a.studentUploadIds || {}))
        for (const id of list || []) pages.add(id);
      for (const r of a.responses || []) if (r.answerRegion?.uploadId) pages.add(r.answerRegion.uploadId);
      continue;
    }
    const touched =
      a.responses.some((r) => leaving.has(r.studentId)) ||
      Object.keys(a.studentUploadIds || {}).some((id) => leaving.has(id)) ||
      (a.studentOrder || []).some((id) => leaving.has(id));
    if (!inClass && !touched) {
      assessments.push(a);
      continue;
    }
    // It stays for the other classes. Only this class's students' work goes
    // (on any test that holds some, not only the ones shared with this class).
    const own = new Set<string>();
    const studentUploadIds: Record<string, string[]> = {};
    for (const [id, list] of Object.entries(a.studentUploadIds || {})) {
      if (leaving.has(id)) for (const u of list || []) own.add(u);
      else studentUploadIds[id] = list;
    }
    for (const list of Object.values(studentUploadIds)) for (const u of list || []) own.delete(u);
    for (const u of own) pages.add(u);
    // A class scan also lists a student's pages in uploadIds, so unlink them
    // there too or the test would keep them forever. Not on a test with no
    // assignment pages of its own: there uploadIds IS the blank test (the test
    // page falls back to it), and a student's page with the same bytes is the
    // same upload id, so stripping it could delete the blank test. Such a
    // test keeps the id, and its file waits for the retention purge. Only a
    // test from before assignment pages were recorded can be such a test
    // (blankMayHideInUploadIds; a newer writing test has no blank at all).
    const blankInUploads = blankMayHideInUploadIds(a);
    assessments.push({
      ...a,
      ...(inClass ? { classId: rest[0], classIds: rest.slice(1) } : {}),
      responses: a.responses.filter((r) => !leaving.has(r.studentId)),
      uploadIds: blankInUploads ? a.uploadIds : (a.uploadIds || []).filter((u) => !own.has(u)),
      ...(a.studentUploadIds ? { studentUploadIds } : {}),
      ...(a.studentOrder ? { studentOrder: a.studentOrder.filter((id) => !leaving.has(id)) } : {}),
    });
  }
  const gone = new Set(deletedAssessmentIds);
  for (const r of w.resources || [])
    if (r.classId === classId && r.uploadId) pages.add(r.uploadId);
  const workspace: Workspace = {
    ...w,
    classes: remaining,
    activeClassId: w.activeClassId === classId ? remaining[0].id : w.activeClassId,
    students: w.students
      .filter((s) => !leaving.has(s.id))
      .map((s) =>
        s.evidence.some((e) => e.assessmentId && gone.has(e.assessmentId))
          ? { ...s, evidence: s.evidence.filter((e) => !e.assessmentId || !gone.has(e.assessmentId)) }
          : s,
      ),
    assessments,
    lessons: (w.lessons || [])
      .filter((l) => l.classId !== classId)
      .map((l) => (l.assessmentId && gone.has(l.assessmentId) ? { ...l, assessmentId: undefined } : l)),
    groups: (w.groups || []).filter((g) => g.classId !== classId),
    resources: (w.resources || []).filter((r) => r.classId !== classId),
  };
  return {
    workspace,
    // Not a page another test or class still uses (the same bytes are one
    // upload).
    uploadIds: uploadsNoLongerUsed(workspace, pages),
    deletedAssessmentIds,
  };
}

/**
 * Everything that goes when a teacher deletes one assessment: the assessment
 * itself (its questions and every student's responses to it, which live on the
 * assessment), the evidence records those responses produced on each student,
 * and any lesson's link to it. Returns the workspace alongside the upload ids
 * the caller must delete from storage -- the assignment pages, the answer-key
 * pages, and every student's scanned work for this assessment.
 *
 * What it LEAVES: the students themselves (only their evidence FROM THIS
 * assessment goes, on every class it was shared with), the class, and other
 * assessments. Server-side, sync_workspace removes the relational assessment
 * row on the next save, which cascades its questions, responses and evidence
 * links; the scan cost-log rows keep their history, their assessment link set
 * to null rather than deleted.
 *
 * Pure; the caller persists the workspace and then deletes the upload ids.
 */
export function deleteAssessment(w: Workspace, assessmentId: string) {
  const target = w.assessments.find((a) => a.id === assessmentId);
  const uploadIds = new Set<string>();
  if (target) {
    for (const id of target.uploadIds || []) uploadIds.add(id);
    for (const id of target.assignmentUploadIds || []) uploadIds.add(id);
    for (const id of target.answerKeyUploadIds || []) uploadIds.add(id);
    for (const pages of Object.values(target.studentUploadIds || {}))
      for (const id of pages || []) uploadIds.add(id);
  }
  const workspace: Workspace = {
      ...w,
      assessments: w.assessments.filter((a) => a.id !== assessmentId),
      students: w.students.map((s) =>
        s.evidence.some((e) => e.assessmentId === assessmentId)
          ? {
              ...s,
              evidence: s.evidence.filter(
                (e) => e.assessmentId !== assessmentId,
              ),
            }
          : s,
      ),
      lessons: (w.lessons || []).map((l) =>
        l.assessmentId === assessmentId
          ? { ...l, assessmentId: undefined }
          : l,
      ),
  };
  // Not a page another test still uses (the same bytes are one upload).
  return { workspace, uploadIds: uploadsNoLongerUsed(workspace, uploadIds) };
}

/**
 * Whether an assessment's questions mean anything in a given class.
 *
 * The questions carry standards from one grade and framework's catalog. Shared
 * into a class on a different one, the alignment scores are measured against
 * standards those children are not being taught, and the class analysis has
 * nothing to match on -- it does not fail, it quietly reports very little.
 *
 * Deliberately only a fact, not a rule. A teacher giving a seventh-grade test
 * to a fourth-grade group for intervention is doing something sensible, and the
 * app has no business refusing it. The picker says which classes are a mismatch
 * and lets the teacher decide, because they know why and we do not.
 */
export function assessmentFitsClass(
  a: Pick<Assessment, "grade" | "framework">,
  c: Pick<Classroom, "grade" | "framework">,
) {
  return c.grade === a.grade && c.framework === a.framework;
}

/**
 * Uses an existing assessment in another class as well. The questions and
 * answer key are shared; each class keeps its own students' work, so nothing
 * one period did shows up in another period's results.
 */
export function shareAssessmentWith(a: Assessment, classIds: string[]): Assessment {
  const added = classIds.filter((id) => id && id !== a.classId);
  if (!added.length) return a;
  return {
    ...a,
    classIds: [...new Set([...assessmentClassIds(a), ...added])].filter(
      (id) => id !== a.classId,
    ),
  };
}
