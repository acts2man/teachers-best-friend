"use client";
import { useEffect, useMemo, useSyncExternalStore } from "react";
import { readJson } from "@/lib/utils";
import { isBuiltInCatalog } from "@/lib/teacher-catalog";
import { scopeKey, withFetchedStandards } from "@/lib/shared-standards";
import type { Standard, Workspace } from "@/lib/teacher-types";

/**
 * The shared standards this tab has fetched beyond the ones that came with the
 * classroom. Kept beside the workspace, not in it, so a reload or a save that
 * replaces the workspace cannot lose them.
 */
type Store = {
  /** Scopes the workspace already carries in full. Null: it carries everything. */
  covered: ReadonlySet<string> | null;
  fetched: ReadonlyMap<string, Standard[]>;
  failed: ReadonlySet<string>;
};
const EMPTY: Store = { covered: null, fetched: new Map(), failed: new Set() };
let store = EMPTY;
const running = new Set<string>();
const listeners = new Set<() => void>();
const update = (next: Partial<Store>) => {
  store = { ...store, ...next };
  listeners.forEach((tell) => tell());
};
const subscribe = (tell: () => void) => {
  listeners.add(tell);
  return () => void listeners.delete(tell);
};
const useStore = () => useSyncExternalStore(subscribe, () => store, () => EMPTY);

/** Called with what GET /api/workspace said it sent. */
export function setCoveredScopes(scopes: string[] | undefined) {
  const covered = scopes ? new Set(scopes) : null;
  // The workspace is newer than anything fetched before it for the same scope.
  update({
    covered,
    fetched: new Map([...store.fetched].filter(([key]) => covered && !covered.has(key))),
    failed: new Set(),
  });
}

async function fetchScope(framework: string, grade: number) {
  const key = scopeKey(framework, grade);
  if (running.has(key)) return;
  running.add(key);
  try {
    const r = await fetch(`/api/standards?${new URLSearchParams({ framework, grade: String(grade) })}`, {
      cache: "no-store",
      signal: AbortSignal.timeout(20_000),
    });
    const d = await readJson(r);
    if (!r.ok || !Array.isArray(d.standards)) throw new Error(d.error);
    update({ fetched: new Map(store.fetched).set(key, d.standards) });
  } catch {
    // Not fatal: the screen says so and offers another try.
    update({ failed: new Set(store.failed).add(key) });
  } finally {
    running.delete(key);
  }
}

/** Asks for one framework and grade if this tab does not have it, and says where that stands. */
export function useSharedStandards(framework: string, grade: number): "ready" | "loading" | "failed" {
  const { covered, fetched, failed } = useStore();
  const key = scopeKey(framework, grade);
  const missing = Boolean(covered && !covered.has(key) && !fetched.has(key) && !failed.has(key));
  useEffect(() => {
    if (missing) void fetchScope(framework, grade);
  }, [missing, framework, grade]);
  return missing ? "loading" : failed.has(key) ? "failed" : "ready";
}

/**
 * Says when a screen's list for this grade is still arriving or did not arrive.
 * A list can look whole and not be: a single standard is sent with the
 * classroom when a score names it.
 */
export function SharedStandardsNotice({ framework, grade }: { framework: string; grade: number }) {
  const status = useSharedStandards(framework, grade);
  // The app carries the built-in grades whole, so nothing there can be missing.
  if (status === "ready" || isBuiltInCatalog(framework, grade)) return null;
  return (
    <p className="quiet-empty" role="status">
      {status === "loading" ? (
        "Loading standards…"
      ) : (
        <>
          Some standards for this grade may be missing because they couldn’t be loaded.{" "}
          <button type="button" className="text-link" onClick={() => tryAgain(framework, grade)}>
            Try again
          </button>
        </>
      )}
    </p>
  );
}

function tryAgain(framework: string, grade: number) {
  update({ failed: new Set([...store.failed].filter((key) => key !== scopeKey(framework, grade))) });
}

/** The classroom with everything fetched so far. */
export function useWithFetchedStandards(w: Workspace | null): Workspace | null {
  const { fetched } = useStore();
  return useMemo(() => w && withFetchedStandards(w, fetched), [w, fetched]);
}
