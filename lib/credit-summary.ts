/** What the Plan and credits page shows, worked out by public.credit_summary(). */
export type CreditSummary = {
  planId: string;
  planName: string;
  quota: number;
  used: number;
  remaining: number;
  /** Reserved for work that is still running. Already counted in `used`. */
  held: number;
  /** The first day of the next period: the day the credits renew. */
  periodEnd: string;
  /** Finished work only, biggest first. Adds up to `used - held`. */
  uses: { label: string; credits: number }[];
};

// The ledger records what kind of request paid for a page. Some of those are
// one thing to a teacher, so they share a line.
const USE_LABELS: Record<string, string> = {
  class_scan: "Student work graded",
  responses: "Student work graded",
  writing: "Student writing graded",
  assignment: "Blank tests and worksheets read",
  answer_key: "Answer keys read",
  rubric: "Rubrics read",
  passage: "Reading passages",
  lesson: "Lesson plans",
  roster: "Class rosters read",
};

/** Null when there is no plan to describe, or the answer is not one we know. */
export function parseCreditSummary(raw: unknown): CreditSummary | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.quota !== "number" || typeof r.used !== "number" || typeof r.period_end !== "string")
    return null;
  const totals = new Map<string, number>();
  for (const [mode, pages] of Object.entries((r.by_mode ?? {}) as Record<string, unknown>)) {
    // A kind added later is still counted, so the list always adds up.
    const label = USE_LABELS[mode] ?? "Other";
    totals.set(label, (totals.get(label) ?? 0) + (Number(pages) || 0));
  }
  return {
    planId: String(r.plan_id ?? ""),
    planName: String(r.plan_name ?? ""),
    quota: r.quota,
    used: r.used,
    remaining: Number(r.remaining) || 0,
    held: Number(r.held) || 0,
    periodEnd: r.period_end,
    uses: [...totals]
      .filter(([, credits]) => credits > 0)
      .map(([label, credits]) => ({ label, credits }))
      .sort((a, b) => b.credits - a.credits || a.label.localeCompare(b.label)),
  };
}
