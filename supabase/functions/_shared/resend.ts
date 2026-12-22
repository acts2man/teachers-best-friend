// Sending email through Resend. Every email the app sends goes through here, so
// the From and Reply-To rules live in one place:
//   From      GradeLume <noreply@mailappsender.com>  (mailappsender.com is verified in Resend)
//   Reply-To  support@gradelume.com on every member email (the footer says so)
//   Owner notices (new contact form, new sign-up, ...) go TO support@gradelume.com.
//
// The API key is the edge-function secret RESEND_API_KEY; callers read it and
// pass it in, so this file has no Deno dependency and the Node tests can load it.

export const FROM_ADDRESS = "GradeLume <noreply@mailappsender.com>";
export const SUPPORT_ADDRESS = "support@gradelume.com";
export const REPLY_TO = SUPPORT_ADDRESS;
export const OWNER_INBOX = SUPPORT_ADDRESS;

export type Outgoing = {
  to: string | string[];
  subject: string;
  html: string;
  text: string;
  /** Defaults to REPLY_TO. */
  replyTo?: string;
};

/** Sends one email; throws with Resend's status and a short reason when it refuses. Returns Resend's id. */
export async function sendEmail(apiKey: string, email: Outgoing, fetchImpl: typeof fetch = fetch): Promise<string> {
  const res = await fetchImpl("https://api.resend.com/emails", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${apiKey}` },
    body: JSON.stringify({
      from: FROM_ADDRESS,
      to: Array.isArray(email.to) ? email.to : [email.to],
      reply_to: email.replyTo ?? REPLY_TO,
      subject: email.subject,
      html: email.html,
      text: email.text,
    }),
  });
  const body = await res.text();
  if (!res.ok) throw new Error(`resend ${res.status}: ${body.slice(0, 200)}`);
  try {
    return String((JSON.parse(body) as { id?: unknown }).id ?? "");
  } catch {
    return "";
  }
}
