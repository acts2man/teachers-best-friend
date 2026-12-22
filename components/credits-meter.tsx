"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Zap } from "lucide-react";
import {
  fetchQuota,
  quotaLevel,
  SCAN_COMPLETE_EVENT,
  type Quota,
} from "@/lib/quota-client";

// Kept across screens, like the workspace itself: each screen mounts the app
// shell again, and a meter that blinked out on every tap would push the menu
// down and back up. Held with the account it belongs to, and only ever shown for
// that account: an app manager can go from their own to a teacher's.
type Known = { account: string; quota: Quota };
let lastKnown: Known | null = null;

const RETRY_MS = 5000;

/**
 * The teacher's balance, as the server would enforce it.
 *
 * Read when a screen opens, when pages are reserved, released or graded
 * (announceScanComplete), and when the teacher comes back to the tab, because
 * grading can finish on the server, or on their other device, with this one
 * asleep. A read that fails keeps the last number and tries once more: the
 * server still refuses what does not fit, and a blank meter says less.
 *
 * `viewed` is the teacher whose account an app manager is looking at, if any.
 */
export function useCredits(enabled: boolean, viewed: string | null): Quota | null {
  const account = viewed ? "viewing:" + viewed : "own";
  const [known, setKnown] = useState<Known | null>(() => lastKnown);
  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    let latest = 0;
    let waiting: ReturnType<typeof setTimeout> | undefined;
    const read = async (mayRetry: boolean) => {
      const mine = ++latest;
      const next = await fetchQuota();
      // An older answer must not overwrite a newer one.
      if (cancelled || mine !== latest) return;
      // An answer about the other account (a view that has just started or
      // lapsed) is not this one's balance. The workspace catches up by itself.
      if (next && next.viewing !== Boolean(viewed)) return;
      if (next) {
        lastKnown = { account, quota: next };
        setKnown(lastKnown);
      } else if (mayRetry && waiting === undefined) {
        schedule(RETRY_MS, false);
      }
    };
    function schedule(ms: number, mayRetry: boolean) {
      waiting = setTimeout(() => {
        waiting = undefined;
        void read(mayRetry);
      }, ms);
    }
    // A class set announces every few students, so announcements that land
    // together share one read.
    const soon = () => {
      clearTimeout(waiting);
      schedule(200, true);
    };
    const onVisible = () => {
      if (document.visibilityState === "visible") soon();
    };
    void read(true);
    window.addEventListener(SCAN_COMPLETE_EVENT, soon);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      cancelled = true;
      clearTimeout(waiting);
      window.removeEventListener(SCAN_COMPLETE_EVENT, soon);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [enabled, account, viewed]);
  return known?.account === account ? known.quota : null;
}

/** "2,940 credits", "1 credit". */
export function creditCount(n: number) {
  return `${n.toLocaleString("en-US")} ${n === 1 ? "credit" : "credits"}`;
}

/** The share of the allowance still left, for a bar that empties as it is used. */
export function percentLeft(q: { quota: number; remaining: number }) {
  if (q.quota <= 0 || q.remaining <= 0) return 0;
  // Never drawn as empty while there is something left.
  return Math.max(2, Math.min(100, Math.round((q.remaining / q.quota) * 100)));
}

function describe(q: Quota) {
  return `${creditCount(q.remaining)} left of ${q.quota.toLocaleString("en-US")}. See your plan and credits`;
}

/** Top of the sidebar: how many credits are left, on every screen. */
export function CreditsMeter({ quota }: { quota: Quota | null }) {
  const known = quota && quota.quota > 0 ? quota : null;
  const level = known ? quotaLevel(known) : "ok";
  return (
    <div className="quota-meter" data-level={level} data-tour="credits">
      <Link
        href="/billing"
        className="quota-link"
        aria-label={known ? describe(known) : "Credits. See your plan and credits"}
      >
        <Zap size={18} aria-hidden="true" />
        <span className="quota-count">
          {known ? (
            <>
              <strong>{known.remaining.toLocaleString("en-US")}</strong>{" "}
              {known.remaining === 1 ? "credit" : "credits"}
            </>
          ) : (
            "Credits"
          )}
        </span>
        {known && (
          <span className="quota-track" aria-hidden="true">
            <span style={{ width: `${percentLeft(known)}%` }} />
          </span>
        )}
      </Link>
      {level !== "ok" && (
        <p className="quota-note">
          {level === "out" ? "You’ve used this period’s credits." : "You’re running low."}{" "}
          <Link href="/billing">See when they renew</Link>
        </p>
      )}
    </div>
  );
}

/** The same number in the top bar on a phone, where the sidebar is closed. */
export function CreditsChip({ quota }: { quota: Quota | null }) {
  if (!quota || quota.quota <= 0) return null;
  return (
    <Link
      href="/billing"
      className="credits-chip"
      data-level={quotaLevel(quota)}
      data-tour="credits"
      aria-label={describe(quota)}
    >
      <Zap size={14} aria-hidden="true" />
      {quota.remaining.toLocaleString("en-US")}
    </Link>
  );
}

/** Settings: the way into the plan page for a teacher looking for their account. */
export function CreditsSettingsCard({ quota }: { quota: Quota | null }) {
  if (!quota || quota.quota <= 0) return null;
  return (
    <section className="panel settings-card credits-card">
      <h2>Your plan and credits</h2>
      <p>
        <strong>{creditCount(quota.remaining)}</strong> left of{" "}
        {quota.quota.toLocaleString("en-US")} this period.
      </p>
      <span className="credits-bar" data-level={quotaLevel(quota)} aria-hidden="true">
        <span style={{ width: `${percentLeft(quota)}%` }} />
      </span>
      <Link href="/billing" className="action secondary small">
        See plan and usage
      </Link>
    </section>
  );
}
