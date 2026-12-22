import "server-only";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { releaseHeaders } from "./app-release";
import { SET_STAGES, spendPage, type FetchRows, type SpendRow } from "./ai-spend";

/**
 * SERVICE-ROLE client. Bypasses every RLS policy.
 * Only ever import this from server components, route handlers, or server
 * actions that have already passed requireAdmin(). Never from a client
 * component, never from anything that ships to the browser.
 */
let _admin: SupabaseClient | null = null;

export function supabaseAdmin(): SupabaseClient {
  if (_admin) return _admin;
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) {
    throw new Error("SUPABASE_SERVICE_ROLE_KEY and NEXT_PUBLIC_SUPABASE_URL are required for admin access");
  }
  _admin = createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { headers: releaseHeaders },
  });
  return _admin;
}

/* ---------- Row types for the admin views ---------- */

export type AdminAccount = {
  teacher_id: string;
  email: string;
  full_name: string | null;
  school_name: string | null;
  district: string | null;
  is_admin: boolean;
  is_app_manager: boolean;
  status: "active" | "suspended" | "deactivated";
  status_reason: string | null;
  plan_id: string;
  plan_name: string;
  price_cents: number;
  scan_quota: number;
  signed_up_at: string;
  last_seen_at: string | null;
  classes: number;
  students: number;
  assessments: number;
  uploads: number;
  storage_bytes: number;
  scans_this_period: number;
  scans_lifetime: number;
  ai_cost_this_period: number;
  ai_cost_lifetime: number;
  last_scan_at: string | null;
  open_tickets: number;
  current_period_start: string;
  current_period_end: string;
  stripe_customer_id: string | null;
  /** Billable, completed scans only — the figure a teacher would call "what a scan costs me". */
  avg_cost_per_scan: number | string;
  avg_cost_per_scan_30d: number | string;
};

export type PlatformStats = {
  teachers_total: number;
  teachers_active_7d: number;
  teachers_active_30d: number;
  signups_7d: number;
  paying_teachers: number;
  mrr_usd: number;
  scans_today: number;
  scans_this_month: number;
  ai_cost_this_month: number;
  /** Billable, completed scans only, all time. Excludes internal runs and failures. */
  avg_cost_per_scan: number | string;
  /** Same filter, 30-day rolling window. */
  avg_cost_per_scan_30d: number | string;
  cache_hit_rate_pct: number | null;
  failed_scans_24h: number;
  open_tickets: number;
  reteaching_unreviewed: number;
  reteaching_entries: number;
  standards_seeded: number;
  storage_bytes_total: number;
  uploads_expiring_7d: number;
};

export type DailyUsage = {
  day: string; scans: number; active_teachers: number; ai_cost: number;
  failed: number; cache_hits: number; cache_misses: number; signups: number;
};

export type ModelCost = {
  model: string; input_tokens: number; output_tokens: number; calls: number;
  input_per_mtok: number; output_per_mtok: number;
};

export type AdminTicket = {
  id: string; ticket_ref: string; subject: string; category: string | null;
  status: string; priority: string; deflected: boolean; ai_confidence: number | null;
  created_at: string; updated_at: string; resolved_at: string | null;
  teacher_email: string; teacher_name: string | null; teacher_id: string;
  plan_id: string | null; plan_name: string | null; plan_price_cents: number | null;
  message_count: number; last_message: string | null;
};

export type PipelineStage = {
  stage: string; model: string; reasoning_effort: "none" | "low" | "medium" | "high";
  max_output_tokens: number; notes: string | null; updated_at: string;
};

export type ModelPrice = {
  model: string; provider: string; input_per_mtok: number;
  cached_input_per_mtok: number; output_per_mtok: number; notes: string | null; active: boolean;
};

export type ReteachingRow = {
  id: string; title: string; error_pattern_key: string; error_pattern_label: string;
  grade_band: string; standard_code: string; subject: string; grade: string;
  review_status: string; quality_score: number | null; times_served: number;
  generation_cost_usd: number; model: string | null; created_at: string; updated_at: string;
};

export type AuditRow = {
  id: number; actor_email: string | null; action: string; target_type: string | null;
  target_id: string | null; detail: Record<string, unknown> | null; created_at: string;
};

export type StandardsCoverage = {
  jurisdiction: string; framework: string; subject: string; grade: string;
  standards: number; embedded: number; active: number;
};

/* ---------- Readers ---------- */

export async function getPlatformStats(): Promise<PlatformStats> {
  const { data, error } = await supabaseAdmin().from("admin_platform_stats").select("*").single();
  if (error) throw error;
  return data as PlatformStats;
}

export async function getAccounts(): Promise<AdminAccount[]> {
  const { data, error } = await supabaseAdmin().from("admin_accounts").select("*").order("last_seen_at", { ascending: false, nullsFirst: false });
  if (error) throw error;
  return data as AdminAccount[];
}

export async function getAccount(id: string): Promise<AdminAccount | null> {
  const { data, error } = await supabaseAdmin().from("admin_accounts").select("*").eq("teacher_id", id).maybeSingle();
  if (error) throw error;
  return data as AdminAccount | null;
}

export async function getDailyUsage(): Promise<DailyUsage[]> {
  const { data, error } = await supabaseAdmin().from("admin_daily_usage").select("*");
  if (error) throw error;
  return data as DailyUsage[];
}

export async function getModelCosts(): Promise<ModelCost[]> {
  const { data, error } = await supabaseAdmin().from("admin_model_costs").select("*");
  if (error) throw error;
  return data as ModelCost[];
}

export async function getTickets(status?: string): Promise<AdminTicket[]> {
  let q = supabaseAdmin().from("admin_tickets").select("*").order("created_at", { ascending: false });
  if (status) q = q.eq("status", status);
  const { data, error } = await q;
  if (error) throw error;
  return data as AdminTicket[];
}

export type PlatformAlert = {
  id: string;
  kind: string;
  message: string;
  detail: Record<string, unknown> | null;
  created_at: string;
};

/**
 * Alerts nobody has acknowledged yet.
 *
 * These are conditions no teacher can resolve -- the AI account out of credit,
 * a spend ceiling reached -- and they are on the overview because the failure
 * they replace was one of these happening quietly while everyone assumed the
 * app was fine.
 */
export async function getOpenAlerts(): Promise<PlatformAlert[]> {
  const { data, error } = await supabaseAdmin()
    .from("platform_alerts")
    .select("id, kind, message, detail, created_at")
    .is("acknowledged_at", null)
    .order("created_at", { ascending: false })
    .limit(20);
  if (error) throw error;
  return (data ?? []) as PlatformAlert[];
}

export async function getPipeline(): Promise<{ stages: PipelineStage[]; models: ModelPrice[] }> {
  const [s, m] = await Promise.all([
    supabaseAdmin().from("pipeline_config").select("*").order("stage"),
    supabaseAdmin().from("model_pricing").select("*").eq("active", true).order("output_per_mtok"),
  ]);
  if (s.error) throw s.error;
  if (m.error) throw m.error;
  return { stages: s.data as PipelineStage[], models: m.data as ModelPrice[] };
}

export async function getReteaching(status?: string): Promise<ReteachingRow[]> {
  let q = supabaseAdmin().from("admin_reteaching").select("*").order("times_served", { ascending: false });
  if (status) q = q.eq("review_status", status);
  const { data, error } = await q.limit(200);
  if (error) throw error;
  return data as ReteachingRow[];
}

export async function getAudit(limit = 200): Promise<AuditRow[]> {
  const { data, error } = await supabaseAdmin().from("admin_audit_log").select("*").order("created_at", { ascending: false }).limit(limit);
  if (error) throw error;
  return data as AuditRow[];
}

/** One message in a support thread, as the admin tickets page selects it. */
export type SupportMessage = {
  ticket_id: string;
  author: "teacher" | "ai" | "staff";
  body: string;
  created_at: string;
};

/** A row of public.teacher_unit_economics, as the usage page renders it. */
export type UnitEconomicsRow = {
  teacher_id: string;
  plan_id: string | null;
  plan_price_usd: number | string | null;
  scan_quota: number | null;
  period: string;
  /** Billable, completed AI calls — the teaching scans the per-scan cost divides by. */
  scans: number | string | null;
  /** Pages billed against quota this month, from the page ledger (the meter). Agrees with the accounts overview. */
  pages_billed: number | string | null;
  /** Every cent spent under this account this month (teaching + admin + failed $0). */
  ai_cost_usd: number | string | null;
  /** The teacher's own billable, completed scans — the cost that belongs to them. */
  teaching_cost_usd: number | string | null;
  /** Admin/library work billed to nobody (billable = false). Shown beside teaching cost, never inside it. */
  admin_cost_usd: number | string | null;
  avg_cost_per_scan: number | string | null;
  library_hits: number | string | null;
  library_misses: number | string | null;
  cache_hit_rate_pct: number | string | null;
  /** What they pay minus TEACHING cost only. */
  gross_margin_usd: number | string | null;
};

export type SharedLibraryRow = { framework: string; grade: string; subject: string; standards: number; detailed: number; updated_at: string | null };

/** Shared standards (usable by every teacher) grouped by framework, grade, and subject. */
export async function getSharedLibrary(): Promise<SharedLibraryRow[]> {
  const { data, error } = await supabaseAdmin().from("standards").select("framework, grade, subject, meta, updated_at").is("teacher_id", null).eq("active", true);
  if (error) throw error;
  const groups = new Map<string, SharedLibraryRow>();
  for (const r of data ?? []) {
    const key = `${r.framework}|${r.grade}|${r.subject}`;
    const g = groups.get(key) ?? { framework: r.framework, grade: r.grade, subject: r.subject, standards: 0, detailed: 0, updated_at: null };
    g.standards += 1;
    if (r.meta && typeof r.meta === "object" && Array.isArray((r.meta as { skills?: unknown }).skills)) g.detailed += 1;
    if (!g.updated_at || (r.updated_at && r.updated_at > g.updated_at)) g.updated_at = r.updated_at;
    groups.set(key, g);
  }
  return [...groups.values()].sort((a, b) => a.framework.localeCompare(b.framework) || Number(a.grade) - Number(b.grade) || a.subject.localeCompare(b.subject));
}

export async function getStandardsCoverage(): Promise<StandardsCoverage[]> {
  const { data, error } = await supabaseAdmin().from("admin_standards_coverage").select("*");
  if (error) throw error;
  return data as StandardsCoverage[];
}

export type CostBreakdown = {
  teacher_id: string; period: string; stage: string; model: string;
  calls: number; completed: number; failed: number; cost_usd: number; avg_cost_complete: number | null;
};

/** Cost grouped by the kind of work and the model that did it. Current month unless `allTime`. */
export async function getCostBreakdown(opts: { teacherId?: string; allTime?: boolean } = {}): Promise<CostBreakdown[]> {
  const now = new Date();
  const monthStart = `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, "0")}-01`;
  let q = supabaseAdmin().from("admin_cost_breakdown").select("*");
  if (opts.teacherId) q = q.eq("teacher_id", opts.teacherId);
  if (!opts.allTime) q = q.eq("period", monthStart);
  const { data, error } = await q;
  if (error) throw error;
  return (data ?? []) as CostBreakdown[];
}

export async function getTeacherScans(teacherId: string, limit = 50) {
  const { data, error } = await supabaseAdmin()
    .from("scans")
    .select("id, teacher_id, status, stage, created_at, completed_at, cost_usd, assessment_id, charge_keys, extract_model, reteach_model, library_hits, library_misses, error")
    .eq("teacher_id", teacherId)
    .order("created_at", { ascending: false })
    .limit(limit);
  if (error) throw error;
  return data;
}

export async function getTeacherAudit(teacherId: string) {
  const { data, error } = await supabaseAdmin()
    .from("admin_audit_log").select("*")
    .eq("target_type", "teacher").eq("target_id", teacherId)
    .order("created_at", { ascending: false }).limit(50);
  if (error) throw error;
  return data as AuditRow[];
}

export type ImpersonationSession = {
  id: string;
  actor_email: string | null;
  teacher_email: string | null;
  teacher_id: string;
  created_at: string;
  ended_at: string | null;
  expires_at: string;
};

/**
 * Every "view as" session, newest first. Closes out any session that ran past
 * its expiry without an explicit stop first, so the list shows a real duration
 * instead of an endless "Active".
 */
export async function getImpersonationSessions(limit = 200): Promise<ImpersonationSession[]> {
  const db = supabaseAdmin();
  await db.rpc("reap_impersonation_sessions");
  const { data, error } = await db
    .from("impersonation_sessions")
    .select("id, teacher_id, app_manager_id, created_at, ended_at, expires_at")
    .order("created_at", { ascending: false })
    .limit(limit);
  if (error || !data) return [];

  // The session rows carry ids only. Resolve both sides in one pass rather
  // than a query per row.
  const ids = [...new Set(data.flatMap((s) => [s.teacher_id, s.app_manager_id]))];
  const { data: people } = await db
    .from("profiles")
    .select("id, email")
    .in("id", ids);
  const emailOf = new Map((people ?? []).map((p) => [p.id, p.email as string | null]));

  return data.map((s) => ({
    id: s.id,
    teacher_id: s.teacher_id,
    actor_email: emailOf.get(s.app_manager_id) ?? null,
    teacher_email: emailOf.get(s.teacher_id) ?? null,
    created_at: s.created_at,
    ended_at: s.ended_at,
    expires_at: s.expires_at,
  }));
}

/**
 * One page of the AI-spend list (lib/ai-spend.ts): every AI call, newest
 * first, with each class set's name reads and grading calls as ONE item and
 * its total -- for one teacher or everyone, one kind of work or all. Pages by
 * item, so it reaches every call ever made, not the latest 50. Test titles
 * are looked up for the calls that name one.
 */
export async function getSpendPage(opts: { teacherId?: string; stage?: string; from?: number }) {
  const db = supabaseAdmin();
  const isSet = !!opts.stage && (SET_STAGES as readonly string[]).includes(opts.stage);
  // A set is name reads AND grading calls: either kind lists the whole set.
  const stages = !opts.stage ? null : isSet ? [...SET_STAGES] : [opts.stage];
  const fetchRows: FetchRows = async (from, size) => {
    let q = db
      .from("scans")
      .select("id, teacher_id, stage, status, created_at, cost_usd, assessment_id, charge_keys")
      .order("created_at", { ascending: false })
      .order("id", { ascending: false });
    if (opts.teacherId) q = q.eq("teacher_id", opts.teacherId);
    if (stages) q = q.in("stage", stages);
    const { data, error } = await q.range(from, from + size - 1);
    if (error) throw error;
    return (data ?? []) as SpendRow[];
  };
  const page = await spendPage(fetchRows, { from: Math.max(0, opts.from ?? 0) });
  const testIds = [...new Set(page.items.map((i) => (i.kind === "set" ? i.assessmentId : i.row.assessment_id)).filter((x): x is string => !!x))];
  const teacherIds = [...new Set(page.items.map((i) => (i.kind === "set" ? i.teacherId : i.row.teacher_id)))];
  let countQ = db.from("scans").select("id", { count: "exact", head: true });
  if (opts.teacherId) countQ = countQ.eq("teacher_id", opts.teacherId);
  if (stages) countQ = countQ.in("stage", stages);
  const [{ data: tests }, { data: people }, { count }] = await Promise.all([
    testIds.length ? db.from("assessments").select("id, title").in("id", testIds) : Promise.resolve({ data: [] as { id: string; title: string }[] }),
    !opts.teacherId && teacherIds.length ? db.from("admin_accounts").select("teacher_id, email").in("teacher_id", teacherIds) : Promise.resolve({ data: [] as { teacher_id: string; email: string }[] }),
    countQ,
  ]);
  return {
    ...page,
    titles: new Map((tests ?? []).map((t) => [t.id as string, t.title as string])),
    emails: new Map((people ?? []).map((p) => [p.teacher_id as string, p.email as string])),
    totalCalls: count ?? 0,
  };
}
