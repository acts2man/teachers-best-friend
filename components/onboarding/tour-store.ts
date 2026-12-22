"use client";
import { useSyncExternalStore } from "react";
import { TOUR_STEPS } from "@/lib/onboarding";

/**
 * Which walkthrough step is showing. Kept outside React because the app shell
 * is mounted afresh between /app and the other screens, and in sessionStorage
 * so a refresh part-way carries on. Never on the account: only started,
 * skipped and done are (settings.onboarding).
 */
const KEY = "gradelume:walkthrough";
/** A walkthrough left open longer than this is not picked up by a refresh. */
const KEEP_MS = 30 * 60 * 1000;

let step: string | null | undefined;
const listeners = new Set<() => void>();

function read(): string | null {
  if (step !== undefined) return step;
  step = null;
  try {
    const saved = JSON.parse(sessionStorage.getItem(KEY) || "null");
    if (saved && Date.now() - saved.at < KEEP_MS && TOUR_STEPS.some((s) => s.id === saved.step)) step = saved.step;
  } catch {
    // No storage, or something else in it: the walkthrough is simply not running.
  }
  return step ?? null;
}

export function setTourStep(next: string | null) {
  step = next;
  try {
    if (next) sessionStorage.setItem(KEY, JSON.stringify({ step: next, at: Date.now() }));
    else sessionStorage.removeItem(KEY);
  } catch {
    // Private mode: it runs, but a refresh ends it.
  }
  listeners.forEach((l) => l());
}

export function useTourStep(): string | null {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    read,
    () => null,
  );
}
