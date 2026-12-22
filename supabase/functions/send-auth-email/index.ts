// Supabase Auth "Send Email" hook: every account email (password reset, sign-up
// confirmation, invitation, magic link, email change, reauthentication code) is
// rendered here in the GradeLume look and sent through Resend.
//
// Why: with no custom SMTP, Supabase's built-in mailer only delivers to the
// project's team addresses, about 2 an hour, so a real teacher never received a
// reset or confirmation email. This hook replaces that mailer.
//
// Called by Supabase Auth, never by the browser: deployed with verify_jwt OFF, and
// every request must carry a valid Standard Webhooks signature made with
// SEND_EMAIL_HOOK_SECRET (the same "v1,whsec_..." value set on the hook in
// Auth > Hooks). It uses no Supabase key.
//
// If this function fails, the account email fails: Supabase shows the person an
// error instead of sending. Switching the hook off in Auth > Hooks falls back to
// the built-in mailer (team addresses only).
//
// The button is Supabase's own verify address (confirmationUrl). Never replace it
// with an app address: the auth server checks the token there and then redirects
// to redirect_to, which it has already matched against the allowed Redirect URLs.
import { Webhook } from "https://esm.sh/standardwebhooks@1.0.0";
import { confirmationUrl, renderAuthEmail } from "../_shared/email-templates.ts";
import { sendEmail } from "../_shared/resend.ts";

type EmailData = {
  token: string;
  token_hash: string;
  redirect_to: string;
  email_action_type: string;
  site_url: string;
  token_new: string;
  token_hash_new: string;
};
type HookUser = { email: string; new_email?: string };

function hookError(status: number, message: string) {
  return new Response(JSON.stringify({ error: { http_code: status, message } }), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

Deno.serve(async (req) => {
  if (req.method !== "POST") return hookError(405, "method not allowed");

  const secret = Deno.env.get("SEND_EMAIL_HOOK_SECRET");
  const apiKey = Deno.env.get("RESEND_API_KEY");
  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  if (!secret || !apiKey || !supabaseUrl) {
    console.error("send-auth-email: missing", [!secret && "SEND_EMAIL_HOOK_SECRET", !apiKey && "RESEND_API_KEY", !supabaseUrl && "SUPABASE_URL"].filter(Boolean).join(", "));
    return hookError(500, "email sending is not configured");
  }

  const payload = await req.text();
  let user: HookUser;
  let data: EmailData;
  try {
    const wh = new Webhook(secret.replace(/^v1,whsec_/, ""));
    ({ user, email_data: data } = wh.verify(payload, Object.fromEntries(req.headers)) as {
      user: HookUser;
      email_data: EmailData;
    });
  } catch {
    return hookError(401, "invalid signature");
  }

  const action = data.email_action_type;
  const ids: string[] = [];
  try {
    if (action === "email_change") {
      // Supabase's field names are reversed here for backward compatibility (docs,
      // Send Email Hook): token_hash_new goes with the CURRENT address and `token`;
      // token_hash with the NEW address and token_new.
      const sends: Promise<string>[] = [];
      if (data.token_hash_new && user.email) {
        const link = confirmationUrl(supabaseUrl, data.token_hash_new, action, data.redirect_to);
        sends.push(sendEmail(apiKey, { to: user.email, ...renderAuthEmail(action, link, data.token, { newEmail: user.new_email, toCurrent: true }) }));
      }
      if (data.token_hash && user.new_email) {
        const link = confirmationUrl(supabaseUrl, data.token_hash, action, data.redirect_to);
        sends.push(sendEmail(apiKey, { to: user.new_email, ...renderAuthEmail(action, link, data.token_new || data.token, { newEmail: user.new_email }) }));
      }
      if (!sends.length) return hookError(400, "email change without a token");
      ids.push(...(await Promise.all(sends)));
    } else {
      // A code-only email (reauthentication) or a security notice
      // (password_changed_notification, ...; off in Auth > Emails today) carries
      // no token hash, so it gets no button rather than a dead one.
      const link =
        action === "reauthentication" || action.endsWith("_notification") || !data.token_hash
          ? ""
          : confirmationUrl(supabaseUrl, data.token_hash, action, data.redirect_to);
      ids.push(await sendEmail(apiKey, { to: user.email, ...renderAuthEmail(action, link, data.token) }));
    }
  } catch (err) {
    // No address in the log: the action and Resend's reason are enough to act on.
    console.error("send-auth-email failed", action, err instanceof Error ? err.message : String(err));
    return hookError(500, "could not send the email");
  }

  console.log("send-auth-email sent", action, ids.join(","));
  return new Response(JSON.stringify({}), { status: 200, headers: { "Content-Type": "application/json" } });
});
