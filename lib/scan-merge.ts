import type { ResolvedGroup } from "./teacher-class-scan";

/**
 * Two devices with the same matching screen open, put together.
 *
 * Whose paper is whose is what files a child's work, so this never guesses. Each
 * paper is compared with `base`, the last version both devices agreed on:
 *
 *   - only one device changed it: that change stands;
 *   - both changed it to the same thing: nothing to settle;
 *   - both changed it, differently: the paper becomes a question for the
 *     teacher (`unassigned: "clash"`), with both answers offered.
 *
 * There is no "the later one wins": the two devices' clocks do not agree, and
 * the later of two different answers is not the right one more often. An
 * earlier plan (#225) numbered every change and let the higher number win.
 */

/** One device's matching screen (or the last one both agreed on). */
export type Matching = {
  groups: ResolvedGroup[] | null;
  discarded: string[];
  /** The graded pages in scan order: what each row's pageIndexes count in. */
  pageUploadIds: string[];
};

/** A value as stable text: object keys sorted, so the same state read back
 * from jsonb (which reorders keys) compares equal. */
export function canonical(v: unknown): string {
  if (Array.isArray(v)) return "[" + v.map(canonical).join(",") + "]";
  if (v && typeof v === "object")
    return (
      "{" +
      Object.keys(v as Record<string, unknown>)
        .sort()
        .filter((k) => (v as Record<string, unknown>)[k] !== undefined)
        .map((k) => JSON.stringify(k) + ":" + canonical((v as Record<string, unknown>)[k]))
        .join(",") +
      "}"
    );
  return JSON.stringify(v ?? null);
}

/** Whose paper it is, and what is still being asked about it. */
const identity = (g: ResolvedGroup) => ({
  studentId: g.studentId,
  name: g.name,
  candidateIds: g.candidateIds,
  suggestedId: g.suggestedId,
  matchConfidence: g.matchConfidence,
  unassigned: (g.unassigned || false) as ResolvedGroup["unassigned"],
  mixedAt: g.unassigned === "mixed" || g.unassigned === "long" ? g.mixedAt : undefined,
  mixedNames: g.unassigned === "mixed" ? g.mixedNames : undefined,
  clashNames: g.unassigned === "clash" ? g.clashNames : undefined,
});
/** The paper itself: its pages and what was read off them. Not the page
 * positions, which are worked out again at the end. */
const paper = (g: ResolvedGroup) => ({
  pageUploadIds: g.pageUploadIds,
  responses: g.responses,
  seenFits: g.seenFits,
  detectedName: g.detectedName,
  confidence: g.confidence,
  nameUploadId: g.nameUploadId,
  nameBox: g.nameBox,
});
const same = (a: unknown, b: unknown) => canonical(a) === canonical(b);

/** The student this paper is answered to, or null while it is a question. */
function answer(g: ResolvedGroup): string | null {
  if (g.unassigned || g.candidateIds.length) return null;
  return g.studentId ?? "new:" + g.name.trim().toLowerCase();
}

/** `g` as a question: two devices gave it to `g`'s student and to `others`'. */
function asked(g: ResolvedGroup, others: ResolvedGroup[]): ResolvedGroup {
  const all = [g, ...others];
  const names = all.flatMap((x) => (x.unassigned === "clash" ? (x.clashNames ?? []) : answer(x) ? [x.name.trim()] : []));
  return {
    ...g,
    studentId: null,
    name: g.detectedName || g.name,
    candidateIds: [...new Set(all.flatMap((x) => [...(x.studentId ? [x.studentId] : []), ...x.candidateIds]))],
    suggestedId: null,
    matchConfidence: 0,
    unassigned: "clash",
    clashNames: [...new Set(names.filter(Boolean))],
    mixedAt: undefined,
    mixedNames: undefined,
  };
}

/** The same paper on both devices. */
function mergeRow(base: ResolvedGroup | undefined, server: ResolvedGroup, local: ResolvedGroup): ResolvedGroup {
  const settled = (who: ResolvedGroup, what: ResolvedGroup) => ({ ...what, ...identity(who) });
  if (!base) {
    // Never agreed on: nothing says which of the two a teacher chose.
    if (same(identity(server), identity(local)) || answer(server) === answer(local)) return server;
    if (!answer(server) || !answer(local)) return settled(answer(server) ? local : server, server);
    return asked(server, [local]);
  }
  const what = same(paper(server), paper(base)) ? local : server;
  if (same(identity(local), identity(base))) return settled(server, what);
  if (same(identity(server), identity(base))) return settled(local, what);
  const [s, l] = [answer(server), answer(local)];
  if (s === l) return settled(server, what);
  // One device answered while the other only re-asked: the answer stands.
  if (!s || !l) return settled(s ? server : local, what);
  return asked(settled(server, what), [local]);
}

/**
 * `m`, with a new key for every row that only shares its number with a row of
 * `had`. Every grading numbers its rows from "group-0" again, so after a new
 * scan (or a page undone and the class graded again) one key is two different
 * papers, and an answer given to the first must never land on the second. The
 * same paper holds the same pages, or some of them (one was undone). With any
 * other page beside them it is a paper nobody was asked about: page ids alone do
 * not tell scans apart, since the same file added again keeps its id.
 */
function samePapers(had: ResolvedGroup[], m: Matching): Matching {
  const before = new Map(had.map((g) => [g.key, new Set(g.pageUploadIds)]));
  const renamed = new Map<string, string>();
  for (const g of m.groups ?? []) {
    const pages = before.get(g.key);
    if (pages && !g.pageUploadIds.every((id) => pages.has(id))) renamed.set(g.key, g.key + "~" + g.pageUploadIds[0]);
  }
  if (!renamed.size) return m;
  const key = (k: string) => renamed.get(k) ?? k;
  return { ...m, groups: m.groups!.map((g) => ({ ...g, key: key(g.key) })), discarded: m.discarded.map(key) };
}

type Row = { g: ResolvedGroup; onServer: boolean; onLocal: boolean };

export function mergeMatching(base: Matching | null, server: Matching, local: Matching): Matching {
  const none: Matching = { groups: null, discarded: [], pageUploadIds: [] };
  const had = base?.groups?.length ? base.groups : null;
  if (had) {
    // The matching both had is gone from one of them: that device saved the
    // class, started over, or is grading again. Its rows must not come back.
    if (!server.groups || !local.groups) return none;
    [server, local] = [samePapers(had, server), samePapers(had, local)];
  } else if (!server.groups || !local.groups) return server.groups ? server : local.groups ? local : none;

  // Pages one device took out of the matching since they agreed.
  const inRun = (m: Matching) => new Set([...m.pageUploadIds, ...(m.groups ?? []).flatMap((g) => g.pageUploadIds)]);
  const [onServer, onLocal] = [inRun(server), inRun(local)];
  const removed = new Set(had ? [...inRun(base!)].filter((id) => !onServer.has(id) || !onLocal.has(id)) : []);

  const baseRows = new Map((had ?? []).map((g) => [g.key, g]));
  const serverRows = new Map(server.groups!.map((g) => [g.key, g]));
  let localGroups = local.groups!;
  let localDiscarded = new Set(local.discarded);
  // Rows are numbered from "group-0" by every grading, so two gradings (or two
  // different splits of one paper) can use one key for different pages.
  const renamed = new Map<string, string>();
  for (const g of localGroups) {
    const s = serverRows.get(g.key);
    if (s && !baseRows.has(g.key) && !same(s.pageUploadIds, g.pageUploadIds)) renamed.set(g.key, g.key + "~" + g.pageUploadIds[0]);
  }
  if (renamed.size) {
    localGroups = localGroups.map((g) => ({ ...g, key: renamed.get(g.key) ?? g.key }));
    localDiscarded = new Set([...localDiscarded].map((k) => renamed.get(k) ?? k));
  }
  const localRows = new Map(localGroups.map((g) => [g.key, g]));

  const rows: Row[] = [];
  for (const s of server.groups!) {
    const l = localRows.get(s.key);
    const b = baseRows.get(s.key);
    if (l) rows.push({ g: mergeRow(b, s, l), onServer: true, onLocal: true });
    // Taken away here (split, or its page undone) and not touched there: gone.
    else if (!b || !same([paper(s), identity(s)], [paper(b), identity(b)])) rows.push({ g: s, onServer: true, onLocal: false });
  }
  localGroups.forEach((l, i) => {
    if (serverRows.has(l.key)) return;
    const b = baseRows.get(l.key);
    if (b && same([paper(l), identity(l)], [paper(b), identity(b)])) return;
    // Beside the row it stood after on this device.
    const before = new Set(localGroups.slice(0, i).map((g) => g.key));
    let at = rows.length;
    while (at > 0 && !before.has(rows[at - 1].g.key)) at--;
    rows.splice(at, 0, { g: l, onServer: false, onLocal: true });
  });

  // An undone page leaves with its answers: a graded row holding it goes
  // whole (its other pages wait to be graded again), as on one device. After
  // the overlaps, so what such a row said about its other pages is heard first.
  const kept = settleOverlaps(rows, baseRows, [serverRows, localRows]).flatMap((g) => {
    const pages = g.pageUploadIds.filter((id) => !removed.has(id));
    if (pages.length === g.pageUploadIds.length) return [g];
    if (!pages.length || g.responses.length) return [];
    return [{ ...g, pageUploadIds: pages, mixedAt: undefined }];
  });

  const run = server.pageUploadIds.filter((id) => !removed.has(id));
  const listed = new Set(run);
  for (const id of [...local.pageUploadIds, ...kept.flatMap((g) => g.pageUploadIds)])
    if (!listed.has(id) && !removed.has(id)) {
      listed.add(id);
      run.push(id);
    }
  const groups = alignRows(kept, run);

  // Set aside or kept: only one of the two can have changed it since `base`.
  const wasAside = new Set(base?.discarded ?? []);
  const serverAside = new Set(server.discarded);
  const aside = (g: ResolvedGroup) => {
    const was = wasAside.has(g.key);
    const here = localRows.has(g.key) ? localDiscarded.has(g.key) : was;
    const there = serverRows.has(g.key) ? serverAside.has(g.key) : was;
    return here !== was ? here : there;
  };
  return {
    groups: groups.length || !local.groups!.length ? groups : null,
    discarded: groups.filter(aside).map((g) => g.key).sort(),
    pageUploadIds: run,
  };
}

/** Each row's page positions, counted in `run`. A row with a page `run` does
 * not have is left as it was (rowLinesUpWith then keeps it out of splits). */
export function alignRows(groups: ResolvedGroup[], run: string[]): ResolvedGroup[] {
  const at = new Map(run.map((id, i) => [id, i]));
  return groups.map((g) =>
    g.pageUploadIds.every((id) => at.has(id)) ? { ...g, pageIndexes: g.pageUploadIds.map((id) => at.get(id)!) } : g,
  );
}

/** What the panel keeps about the run behind a matching. */
export type ShownRun<N extends { page: number }> = { names: N[]; ids: string[]; nameIds: (string | null)[] };

/** The run, with its pages in the order `ids` now has them: another device's
 * pages were merged in, or one of its own taken out. */
export function alignRun<N extends { page: number }>(run: ShownRun<N>, ids: string[]): ShownRun<N> {
  if (run.ids.length === ids.length && run.ids.every((id, i) => id === ids[i])) return run;
  const now = new Map(ids.map((id, i) => [id, i]));
  const before = new Map(run.ids.map((id, i) => [id, i]));
  return {
    names: run.names.flatMap((n) => {
      const page = now.get(run.ids[n.page]);
      return page === undefined ? [] : [{ ...n, page }];
    }),
    ids,
    nameIds: ids.map((id) => run.nameIds[before.get(id) ?? -1] ?? null),
  };
}

/**
 * No page on two rows. They meet when one device split a paper the other
 * renamed, or both split it. The split is kept (it tells two children apart);
 * with two different splits, the account's. A student only the dropped row named
 * becomes a question on the rows that hold its pages, never lost in silence.
 *
 * Two rows that one device already had with the same page did not meet here:
 * the same picture was added twice and given to two students. Both stay.
 */
function settleOverlaps(rows: Row[], base: Map<string, ResolvedGroup>, sides: Map<string, ResolvedGroup>[]): ResolvedGroup[] {
  const meetOn = (a: ResolvedGroup, b: ResolvedGroup) =>
    a.pageUploadIds.some(
      (id) =>
        b.pageUploadIds.includes(id) &&
        !sides.some((m) => [a, b].every((g) => m.get(g.key)?.pageUploadIds.includes(id))),
    );
  const group = rows.map((_, i) => i);
  const root = (i: number): number => (group[i] === i ? i : (group[i] = root(group[i])));
  const holders = new Map<string, number[]>();
  let meet = false;
  rows.forEach((r, i) => {
    for (const id of new Set(r.g.pageUploadIds)) {
      const others = holders.get(id) ?? [];
      for (const other of others)
        if (root(other) !== root(i) && meetOn(rows[other].g, r.g)) {
          group[root(i)] = root(other);
          meet = true;
        }
      holders.set(id, [...others, i]);
    }
  });
  if (!meet) return rows.map((r) => r.g);
  const clusters = new Map<number, Row[]>();
  rows.forEach((r, i) => clusters.set(root(i), [...(clusters.get(root(i)) ?? []), r]));
  const out = new Map<string, ResolvedGroup>();
  for (const cluster of clusters.values()) {
    if (cluster.length === 1) {
      out.set(cluster[0].g.key, cluster[0].g);
      continue;
    }
    const isNew = (r: Row) => !base.has(r.g.key);
    const bothNew = cluster.some((r) => isNew(r) && r.onServer) && cluster.some((r) => isNew(r) && r.onLocal);
    const useLocal = !cluster.some((r) => isNew(r) && r.onServer) && cluster.some((r) => isNew(r) && r.onLocal);
    const winners: ResolvedGroup[] = [];
    const losers: Row[] = [];
    for (const r of cluster) {
      if ((useLocal ? r.onLocal : r.onServer) && !winners.some((w) => meetOn(w, r.g))) winners.push(r.g);
      else losers.push(r);
    }
    for (const g of winners) {
      const others = losers
        .filter((r) => meetOn(g, r.g))
        .filter((r) => {
          const was = base.get(r.g.key);
          const samePaper = same(r.g.pageUploadIds, g.pageUploadIds);
          if (bothNew && !samePaper) return true;
          return answer(r.g) !== answer(g) && (!was || !same(identity(was), identity(r.g)));
        })
        .map((r) => r.g);
      out.set(g.key, others.length ? asked(g, others) : g);
    }
  }
  return rows.flatMap((r) => {
    const g = out.get(r.g.key);
    return g ? [g] : [];
  });
}
