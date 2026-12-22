import "server-only";
import { HttpError } from "@/lib/http-error";
import { supabaseAdmin } from "@/lib/supabase-admin";

/**
 * Writes one admin_audit_log line for an admin action that has no admin_*
 * database function writing its own, and throws when it cannot.
 *
 * Call it BEFORE the change: the audit page says it lists every admin action,
 * so an action that cannot be recorded does not happen (the same rule as
 * app/api/admin/export). `detail` carries ids and counts, never a name or a
 * student's work.
 */
export async function auditAdmin(
  actor: string,
  action: string,
  targetType: string,
  targetId: string | null,
  detail: Record<string, unknown> | null = null,
  ip: string | null = null,
): Promise<void> {
  const { data, error } = await supabaseAdmin().rpc("admin_log", {
    p_actor: actor,
    p_action: action,
    p_target_type: targetType,
    p_target_id: targetId,
    p_detail: detail,
    p_ip: ip,
  });
  if (error || data == null) {
    console.error("Admin audit write failed", action, error?.message ?? "no row written");
    throw new HttpError(
      503,
      "This could not be recorded in the audit log, so it was not done. Please try again.",
    );
  }
}
