/**
 * The second sign-in step for administrators: a six-digit code from an
 * authenticator app on their phone, on top of the password.
 *
 * It is asked for only of an administrator who has turned it on, and only for
 * the admin pages, the "view as" tools and the test replay. The code is good
 * for twelve hours on that browser; Supabase keeps a sign-in open for months,
 * so without a time limit one code would last as long.
 *
 * Pure, so it can be tested without a session.
 */
export const SECOND_STEP_HOURS = 12;

export type SecondStep = "off" | "needed" | "ok";

type Factor = { factor_type?: string; status?: string };
type Claims = { aal?: unknown; amr?: unknown } | null | undefined;

export function secondStep(factors: Factor[] | null | undefined, claims: Claims, nowMs: number): SecondStep {
  if (!(factors ?? []).some((f) => f.status === "verified")) return "off";
  if (claims?.aal !== "aal2" || !Array.isArray(claims.amr)) return "needed";
  const last = Math.max(
    0,
    ...claims.amr
      .filter((m): m is { method: string; timestamp: number } => m?.method === "totp" && typeof m?.timestamp === "number")
      .map((m) => m.timestamp),
  );
  return nowMs - last * 1000 < SECOND_STEP_HOURS * 3_600_000 ? "ok" : "needed";
}
