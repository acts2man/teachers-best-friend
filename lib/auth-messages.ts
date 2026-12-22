/**
 * Plain-English words for the Supabase auth errors a teacher can meet on the
 * sign-in, forgot-password and new-password screens. The raw messages are
 * accurate but some are jargon ("reauthentication") and none says what to do
 * next. Unknown errors keep Supabase's own text, which is better than a vague
 * one.
 */
const BY_CODE: Record<string, string> = {
  same_password: "That’s the password you already have. Choose a different one.",
  weak_password:
    "That password is too easy to guess. Try a longer one, or mix in numbers and symbols.",
  reauthentication_needed:
    "For security, this change needs a fresh reset link. Ask for a new one from the sign-in page, then open it straight away.",
  over_email_send_rate_limit:
    "Too many emails have been sent just now. Wait a few minutes, then try again.",
  over_request_rate_limit: "Too many tries just now. Wait a minute, then try again.",
  invalid_credentials: "That email and password don’t match an account. Check them, or choose “Forgot your password?”.",
  mfa_verification_failed: "That code didn’t work. Codes change every 30 seconds, so type the one showing now.",
  mfa_challenge_expired: "That took too long. Type the code your phone shows now.",
  user_banned: "This account has been closed. If you think that’s a mistake, email hello@ateachersbestfriend.com.",
  email_not_confirmed:
    "This account’s email isn’t confirmed yet. Open the confirmation email we sent, then sign in.",
};

export function authMessage(caught: unknown, fallback: string): string {
  if (!(caught instanceof Error)) return fallback;
  const code = (caught as { code?: unknown }).code;
  if (typeof code === "string" && BY_CODE[code]) return BY_CODE[code];
  // The session behind a reset link lapsed while the form was open.
  if (caught.name === "AuthSessionMissingError")
    return "Your reset link has expired. Ask for a new one from the sign-in page.";
  // supabase-js wraps a failed fetch and a 5xx in this, whatever the browser
  // called it ("Failed to fetch", "Load failed", "NetworkError ...").
  if (caught.name === "AuthRetryableFetchError")
    return "We couldn’t reach the sign-in service. Check your internet connection and try again.";
  // "For security purposes, you can only request this after 42 seconds."
  if (/only request this after/i.test(caught.message))
    return "A link was sent less than a minute ago. Wait a minute before asking for another.";
  if (/failed to fetch|load failed|networkerror/i.test(caught.message))
    return "We couldn’t reach the sign-in service. Check your internet connection and try again.";
  return caught.message || fallback;
}

/** A `next` path that stays on this site. Parsed, not pattern-matched: the
 * URL parser reads "//x" and "/\\x" as another host and strips tabs and line
 * breaks first ("/\t/x" is "//x"), so a string check let some through
 * (`/login?next=/%5Cevil.example` sent a teacher off-site after signing in).
 * Whatever survives must resolve on this site; the path, query and hash of
 * that resolution are returned, never the raw string. */
export function safeNext(value: string | null): string {
  if (!value || !value.startsWith("/")) return "/app";
  const base = "https://same-site.invalid";
  let url: URL;
  try {
    url = new URL(value, base);
  } catch {
    return "/app";
  }
  if (url.origin !== base) return "/app";
  const path = url.pathname + url.search + url.hash;
  // A pathname that itself starts "//" would be read as a host on the next hop.
  return path.startsWith("//") ? "/app" : path;
}
