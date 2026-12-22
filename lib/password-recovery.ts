// Password-reset links, wherever they land.
//
// The reset email's button goes to Supabase's verify address, which checks the
// token and then sends the browser to the redirect_to the app asked for:
// /auth/callback?next=/reset-password&code=... (this app signs in with PKCE, so
// the link carries a one-time code, not a session). Two things can go wrong
// with that, and both are handled here rather than left to chance:
//
// 1. Supabase refuses a redirect_to that is not on its Redirect URLs list and
//    falls back to the bare Site URL: https://gradelume.com/?code=... Nothing on
//    the home page reads that code, so the teacher saw the marketing page and no
//    way to set a password. strayAuthLinkTarget() sends any page that receives
//    such a code on to /auth/callback (components/recovery-redirect.tsx).
// 2. A code that turns out to be a password reset must open the reset page even
//    when `next` was lost on the way. isRecoverySession() reads the signed-in
//    session's own record of how it was made (the "amr" claim Supabase puts in
//    the access token: method "recovery" for a reset link).

/** Where a reset link that failed is sent: the reset page's "expired" state. */
export const RESET_LINK_INVALID = "/reset-password?link=invalid";

function claims(accessToken: string): Record<string, unknown> | null {
  const part = accessToken.split(".")[1];
  if (!part) return null;
  try {
    const b64 = part.replace(/-/g, "+").replace(/_/g, "/");
    const padded = b64 + "=".repeat((4 - (b64.length % 4)) % 4);
    // atob exists in browsers and in Node 16+; the round trip through
    // percent-escapes turns its bytes back into UTF-8 text.
    const json = decodeURIComponent(
      Array.from(atob(padded), (c) => "%" + c.charCodeAt(0).toString(16).padStart(2, "0")).join(""),
    );
    const value = JSON.parse(json);
    return value && typeof value === "object" ? (value as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

/**
 * True when this session was made by opening a password-reset link. Only for
 * routing a fresh session to the reset page: it reads the token without checking
 * its signature, which is fine there (the session was just issued to this server
 * by Supabase) and never fine for an access decision.
 */
export function isRecoverySession(accessToken: string | null | undefined): boolean {
  if (!accessToken) return false;
  const amr = claims(accessToken)?.amr;
  return Array.isArray(amr) && amr.some((entry) => (entry as { method?: unknown } | null)?.method === "recovery");
}

/**
 * Where /auth/callback sends someone whose link could not be used: a reset link
 * to the reset page (it explains and offers a new link), anything else to sign in.
 */
export function failedLinkTarget(next: string): string {
  return next === "/reset-password" ? RESET_LINK_INVALID : "/login?error=confirmation";
}

/**
 * The address to move to when the home page's URL holds an email link's code,
 * or null. Only the home page: that is where Supabase's fallback (the bare Site
 * URL) lands. Every other page must be left alone, because on the live site the
 * callback's redirect arrives with the link's query still attached
 * (/reset-password?code=...&next=..., seen 22 Dec 2026): that code has already
 * been traded, and sending it back to the callback would fail the reset. Only a
 * code that looks like Supabase's (a UUID) counts.
 */
export function strayAuthLinkTarget(location: { pathname: string; search: string }): string | null {
  if (location.pathname !== "/") return null;
  const code = new URLSearchParams(location.search).get("code");
  if (!code || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(code)) return null;
  // /app is only the fallback: a reset code goes to /reset-password whatever
  // `next` says (isRecoverySession, in the callback).
  return `/auth/callback?code=${encodeURIComponent(code)}&next=${encodeURIComponent("/app")}`;
}
