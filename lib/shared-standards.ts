/**
 * The shared standards library is every state and grade any teacher has ever
 * looked up, so it only grows. Opening the app used to send all of it to every
 * teacher (LOAD-4, 22 Dec 2026). Now the workspace carries the part the
 * classroom uses, and a screen showing another grade fetches that one
 * (GET /api/standards, components/shared-standards.tsx).
 *
 * Only what the browser receives changes: the server's own reads
 * (readWorkspace, and so grading) still see the whole library.
 */
import type { Standard, Workspace } from "@/lib/teacher-types";

export const scopeKey = (framework: string, grade: number) => `${framework}|${grade}`;

/** Every framework and grade a class, a test or a saved lesson is in. */
export function scopesInUse(w: Pick<Workspace, "classes" | "assessments" | "lessons">): string[] {
  const scopes = new Set<string>();
  for (const x of [...w.classes, ...w.assessments, ...(w.lessons ?? [])])
    if (x.framework && x.grade !== undefined) scopes.add(scopeKey(x.framework, x.grade));
  return [...scopes];
}

/**
 * The shared standards in those scopes, plus any single standard whose code the
 * classroom mentions anywhere: reports look a title up by code alone.
 * Order is kept; the reports list standards in it.
 */
export function sharedStandardsInUse(w: Workspace): Standard[] {
  const scopes = new Set(scopesInUse(w));
  const mentioned = new Set<string>();
  const codes = new Set(w.sharedStandards.map((s) => s.code));
  const walk = (value: unknown) => {
    if (typeof value === "string") {
      if (codes.has(value)) mentioned.add(value);
    } else if (value && typeof value === "object") Object.values(value).forEach(walk);
  };
  walk({ ...w, sharedStandards: undefined });
  return w.sharedStandards.filter(
    (s) => scopes.has(scopeKey(s.framework, s.grade)) || mentioned.has(s.code),
  );
}

/** The workspace with whole fetched scopes in place of any strays the server sent for them. */
export function withFetchedStandards(w: Workspace, fetched: ReadonlyMap<string, Standard[]>): Workspace {
  if (!fetched.size) return w;
  return {
    ...w,
    sharedStandards: [
      ...w.sharedStandards.filter((s) => !fetched.has(scopeKey(s.framework, s.grade))),
      ...[...fetched.values()].flat(),
    ],
  };
}
