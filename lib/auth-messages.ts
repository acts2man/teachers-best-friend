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
  invalid_credentials: "That email and password don’t match an account. Check them, or reset your password.",
  email_not_confirmed:
    "This account’s email isn’t confirmed yet. Open the confirmation email we sent, then sign in.",
};

export function authMessage(caught: unknown, fallback: string): string {
  if (!(caught instanceof Error)) return fallback;
  const code = (caught as { code?: unknown }).code;
  if (typeof code === "string" && BY_CODE[code]) return BY_CODE[code];
  // "For security purposes, you can only request this after 42 seconds."
  if (/only request this after/i.test(caught.message))
    return "A link was sent less than a minute ago. Wait a minute before asking for another.";
  if (/failed to fetch|network/i.test(caught.message))
    return "We couldn’t reach the sign-in service. Check your internet connection and try again.";
  return caught.message || fallback;
}

/** A `next` path that stays on this site. "//x" and "/\x" are both read by
 * browsers (and `new URL`) as another host, so both are refused. */
export function safeNext(value: string | null) {
  return value?.startsWith("/") && !value.startsWith("//") && !value.includes("\\")
    ? value
    : "/app";
}
