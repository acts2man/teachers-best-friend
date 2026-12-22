"use client";
import { useSyncExternalStore } from "react";
import { TOUR_STEPS } from "@/lib/onboarding";

/**
 * Where the walkthrough is. Kept outside React because the app shell is mounted
 * afresh between screens, and in sessionStorage so a refresh part-way carries
 * on. Never on the account: only started, skipped and done are
 * (settings.onboarding).
 */
export type Tour = {
  step: string;
  /** The teacher pressed Back, so a thing that is not there is passed over that way. */
  back?: boolean;
  /** One part on its own, from How to use. */
  part?: string;
  /** The class it was started from, to go back to. */
  home?: string;
};

const KEY = "gradelume:walkthrough";
/** A walkthrough left open longer than this is not picked up by a refresh. */
const KEEP_MS = 30 * 60 * 1000;

let tour: Tour | null | undefined;
let welcomeClosed = false;
let arrived = false;
const listeners = new Set<() => void>();
const tell = () => listeners.forEach((l) => l());

function read(): Tour | null {
  if (tour !== undefined) return tour;
  tour = null;
  try {
    const { at, ...saved } = JSON.parse(sessionStorage.getItem(KEY) || "null") ?? {};
    if (Date.now() - at < KEEP_MS && TOUR_STEPS.some((s) => s.id === saved.step)) tour = saved as Tour;
  } catch {
    // No storage, or something else in it: the walkthrough is simply not running.
  }
  return tour;
}

export function setTour(next: Tour | null) {
  tour = next;
  try {
    if (next) sessionStorage.setItem(KEY, JSON.stringify({ ...next, at: Date.now() }));
    else sessionStorage.removeItem(KEY);
  } catch {
    // Private mode: it runs, but a refresh ends it.
  }
  tell();
}

/** Answered on this visit, whether or not that could be saved, so it is not
 * asked twice. A visit that never saved it is asked again. */
export function closeWelcome() {
  welcomeClosed = true;
  tell();
}

/** True once for each time the app is loaded. */
export function firstArrival(): boolean {
  const first = !arrived;
  arrived = true;
  return first;
}

function subscribe(l: () => void) {
  listeners.add(l);
  return () => listeners.delete(l);
}
export const useTour = () => useSyncExternalStore(subscribe, read, () => null);
export const useTouring = () => useTour() !== null;
export const useWelcomeClosed = () => useSyncExternalStore(subscribe, () => welcomeClosed, () => false);
