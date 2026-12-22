"use client";
import { readJson } from "@/lib/utils";

import { useCallback, useEffect, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { CreditCard, ExternalLink, LoaderCircle } from "lucide-react";
import { toast } from "sonner";
import { useTeacher } from "./teacher-context";
import { Action, PageTitle, Pill } from "./teacher-shared";
import { describeFailure } from "@/lib/connection";
import { quotaLevel, SCAN_COMPLETE_EVENT } from "@/lib/quota-client";
import type { CreditSummary } from "@/lib/credit-summary";
import { creditCount, percentLeft } from "./credits-meter";

type Plan = { id: string; name: string; price_cents: number; scan_quota: number };
type Current = {
  planId: string;
  planName: string | null;
  quota: number | null;
  status: string;
  periodEnd: string;
  hasCustomer: boolean;
  hasSubscription: boolean;
};
type State = {
  billingEnabled: boolean;
  plans: Plan[];
  current: Current | null;
  credits: CreditSummary | null;
};

/** $19.99 keeps its cents; $0 and whole dollars read cleanly. */
function price(cents: number) {
  return cents === 0 ? "$0" : `$${(cents / 100).toFixed(cents % 100 === 0 ? 0 : 2)}`;
}

/** "3 October 2026" rather than an ISO string a teacher has to decode. */
function renewal(date: string) {
  const d = new Date(`${date}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return date;
  return d.toLocaleDateString(undefined, {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });
}

/** The stored name of the pilot plan is a note to ourselves: "Beta (comped)". */
function planTitle(id: string | undefined, name: string | null | undefined) {
  return id === "beta" ? "Beta" : name || "Free";
}

function statusNote(current: Current) {
  if (current.status === "past_due")
    return "Your last payment didn’t go through. Your plan is still working while the card is retried — updating it in Manage billing fixes it.";
  if (current.status === "canceled")
    return "Your plan was cancelled. You’re back on the free plan.";
  return null;
}

/**
 * What is left, what is held, when it renews and where it went. Every number
 * comes from one database read, so they always add up.
 */
function CreditUsage({ credits }: { credits: CreditSummary }) {
  const level = quotaLevel({ ...credits, canScan: credits.remaining > 0 });
  return (
    <>
      <p className="billing-left">
        <strong className="tabular">{credits.remaining.toLocaleString("en-US")}</strong>{" "}
        of {creditCount(credits.quota)} left
      </p>
      <span className="credits-bar" data-level={level} aria-hidden="true">
        <span style={{ width: `${percentLeft(credits)}%` }} />
      </span>
      <dl className="billing-facts">
        <div>
          <dt>Used this period</dt>
          <dd>{creditCount(credits.used - credits.held)}</dd>
        </div>
        {credits.held > 0 && (
          <div>
            <dt>Held for work still running</dt>
            <dd>{creditCount(credits.held)}</dd>
          </div>
        )}
        <div>
          <dt>Credits renew</dt>
          <dd>{renewal(credits.periodEnd)}</dd>
        </div>
      </dl>
      {credits.held > 0 && (
        <p className="billing-small">
          Held credits are already taken off what you have left. They come back
          if the work doesn’t finish.
        </p>
      )}
      <h3 className="billing-uses-title">Where your credits went</h3>
      {credits.uses.length ? (
        <ul className="billing-uses">
          {credits.uses.map((u) => (
            <li key={u.label}>
              <span>{u.label}</span>
              <span className="tabular">{creditCount(u.credits)}</span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="billing-small">Nothing used yet this period.</p>
      )}
      <p className="billing-small">
        On the renewal date you go back to {creditCount(credits.quota)}. Unused
        credits don’t carry over.
      </p>
    </>
  );
}

/**
 * Plan and credits, inside the app.
 *
 * Written so that it is honest in the state it is actually in today: there is
 * no Stripe account, so nothing here can be bought. The plans are still shown
 * -- a teacher deciding whether this is worth paying for should be able to see
 * what it costs -- but the buttons say "Opening soon" and are disabled. The
 * thing we never wanted was a button that looks live, takes a click, and
 * returns an error.
 */
export function BillingView() {
  const { refreshQuota } = useTeacher();
  const [state, setState] = useState<State | null>(null);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const params = useSearchParams();
  // Derived, not copied into state. A teacher who clicked "Choose Tier 2" on
  // the marketing site arrives at /billing?plan=tier2, and that choice is
  // already state -- it lives in the URL. Copying it through an effect would
  // render once without it and once with, which is the flicker described in
  // docs/url-derived-state.md.
  const wanted = params.get("plan");

  // Reads can overlap when work is held and then finishes; only the newest
  // answer may be shown. `asked` is a teacher pressing Try again, who must hear
  // about a second failure.
  const latest = useRef(0);
  const load = useCallback(async (asked = false) => {
    const mine = ++latest.current;
    try {
      const r = await fetch("/api/billing/state", { cache: "no-store" });
      const d = await readJson(r);
      if (!r.ok) throw new Error(d.error);
      if (mine !== latest.current) return;
      setState(d as State);
      setFailed("");
      if (asked && !d.credits) toast.error("Your credits still couldn’t be loaded. Try again in a minute.");
    } catch (e) {
      if (mine !== latest.current) return;
      const message = describeFailure(e, "Couldn’t load your plan.");
      setFailed(message);
      if (asked) toast.error(message);
    } finally {
      // An older read must not end the wait: the page would call them Free.
      if (mine === latest.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    // load() awaits before it sets state: a plain load-on-mount, not a
    // synchronous setState.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
    // Grading in this tab, or finished on the server while the teacher was in
    // another one, changes these numbers.
    const again = () => {
      if (document.visibilityState === "visible") void load();
    };
    window.addEventListener(SCAN_COMPLETE_EVENT, again);
    document.addEventListener("visibilitychange", again);
    return () => {
      window.removeEventListener(SCAN_COMPLETE_EVENT, again);
      document.removeEventListener("visibilitychange", again);
    };
  }, [load]);

  // A teacher who picked a plan on the marketing site arrives at
  // /billing?plan=tier2. Highlight it so the choice they already made is still
  // visible after signing up, rather than dropping them on a generic page and
  // making them choose twice.
  // Coming back from Stripe. A toast and a meter refresh, no state of its own.
  const checkout = params.get("checkout");
  useEffect(() => {
    if (checkout === "done") {
      toast.success("You’re all set — your new plan is active.");
      refreshQuota();
    }
    if (checkout === "cancelled") toast("Checkout cancelled. Nothing was charged.");
  }, [checkout, refreshQuota]);

  async function choose(plan: string) {
    setBusy(plan);
    try {
      const r = await fetch("/api/billing/checkout", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ plan }),
      });
      const d = await readJson(r);
      if (!r.ok) throw new Error(d.error);
      window.location.assign(d.url);
    } catch (e) {
      toast.error(describeFailure(e, "Couldn’t open checkout."));
      setBusy(null);
    }
  }

  async function managePlan() {
    setBusy("portal");
    try {
      const r = await fetch("/api/billing/portal", { method: "POST" });
      const d = await readJson(r);
      if (!r.ok) throw new Error(d.error);
      window.location.assign(d.url);
    } catch (e) {
      toast.error(describeFailure(e, "Couldn’t open billing."));
      setBusy(null);
    }
  }

  if (loading)
    return (
      <section className="view">
        <PageTitle eyebrow="" title="Plan and credits" description="" />
        <p className="muted">
          <LoaderCircle className="spin" size={16} aria-hidden="true" /> Loading your plan…
        </p>
      </section>
    );

  // Not loaded is not "Free": showing the free plan and "opening soon" here
  // told a teacher something about their account that nobody had read.
  if (failed && !state)
    return (
      <section className="view billing-view">
        <PageTitle eyebrow="" title="Plan and credits" description="What you're on, what you've used, and what the other plans cost." />
        <div className="error-banner" role="alert">
          <span>{failed}</span>
          <button
            type="button"
            onClick={() => {
              setLoading(true);
              void load();
            }}
          >
            Try again
          </button>
        </div>
      </section>
    );

  const current = state?.current ?? null;
  const enabled = Boolean(state?.billingEnabled);
  const note = current ? statusNote(current) : null;
  const credits = state?.credits ?? null;

  return (
    <section className="view billing-view">
      <PageTitle
        eyebrow=""
        title="Plan and credits"
        description="What you're on, what you've used, and what the other plans cost."
      />

      <div className="panel billing-current" data-tour="plan">
        <div className="billing-current-head">
          <div>
            <p className="eyebrow">YOUR PLAN</p>
            <h2>{planTitle(current?.planId, current?.planName)}</h2>
            {current?.planId === "beta" && (
              <p className="billing-plan-note">
                You’re helping us test, so this plan costs you nothing.
              </p>
            )}
          </div>
          {current?.hasCustomer && enabled && (
            <Action
              variant="secondary small"
              disabled={busy !== null}
              onClick={managePlan}
            >
              {busy === "portal" ? (
                <LoaderCircle className="spin" size={15} />
              ) : (
                <CreditCard size={15} />
              )}
              Manage billing
            </Action>
          )}
        </div>
        {credits ? (
          <CreditUsage credits={credits} />
        ) : (
          <p className="billing-note" role="status">
            Your credits couldn’t be loaded just now.{" "}
            <button type="button" className="text-link" onClick={() => void load(true)}>
              Try again
            </button>
          </p>
        )}
        {note && <p className="billing-note">{note}</p>}
      </div>

      {!enabled && (
        <p className="billing-soon">
          Paid plans are opening soon. Your free account keeps working in the
          meantime, and nothing here will charge you until you choose to.
        </p>
      )}

      <ul className="billing-plans">
        {(state?.plans ?? []).map((p) => {
          const isCurrent = current?.planId === p.id;
          const preselected = wanted === p.id;
          return (
            <li
              key={p.id}
              className={`billing-plan${preselected ? " is-wanted" : ""}${isCurrent ? " is-current" : ""}`}
            >
              <span className="billing-plan-name">{p.name}</span>
              <span className="billing-plan-price">
                {price(p.price_cents)}
                <small>/month</small>
              </span>
              <span className="billing-plan-quota">
                <strong className="tabular">{p.scan_quota.toLocaleString("en-US")}</strong> credits per month
              </span>
              {isCurrent ? (
                <Pill>Your plan</Pill>
              ) : (
                <Action
                  variant={preselected ? "" : "secondary"}
                  // Disabled, and labelled so it is obvious why. Never a live
                  // button that leads to an error.
                  disabled={!enabled || busy !== null}
                  onClick={() => choose(p.id)}
                >
                  {busy === p.id && <LoaderCircle className="spin" size={15} />}
                  {enabled ? `Choose ${p.name}` : "Opening soon"}
                </Action>
              )}
            </li>
          );
        })}
      </ul>

      <p className="billing-small">
        1 credit = 1 page you photograph or upload. A page is never charged
        twice, however many times we look at it, and re-grading work you’ve
        already scanned is free. Generating a lesson plan is 1 credit, and that
        covers all three versions (Visual, Hands-on and Auditory); adding a
        question to it is free. If a lesson doesn’t fully come back, the credit
        is given back.{" "}
        <a href="/#pricing" target="_blank" rel="noreferrer">
          See the full comparison <ExternalLink size={13} aria-hidden="true" />
        </a>
      </p>
    </section>
  );
}
