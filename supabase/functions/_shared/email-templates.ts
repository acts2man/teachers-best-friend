// The GradeLume email look, shared by every email the app sends: the account
// emails from send-auth-email today, and any later one (contact form, help desk,
// receipts). Plain TypeScript with no Deno or npm imports, so the Node test suite
// can load it (tests/auth-email-templates.test.mjs).
//
// Email clients ignore <style> blocks and web fonts, so everything is inline
// styles on tables, with system fonts.

export const SITE_URL = "https://gradelume.com";
export const SITE_LABEL = "gradelume.com";
export const LOGO_URL = `${SITE_URL}/brand/gradelume-logo.png`;

/** The app's own colours (app/tbf-tokens.css). */
export const BRAND = {
  ink: "#1B2A41",
  inkSoft: "#4A5568",
  muted: "#667085",
  mark: "#2F7D4F",
  markDeep: "#235F3C",
  markTint: "#E4F2EA",
  rule: "#DCE7F5",
  paper: "#FBFBF9",
  pageBg: "#F1F1EC",
};

/** Every member email carries this under the footer: From is a no-reply address, Reply-To is support. */
export const REPLY_NOTE = "This inbox isn't monitored. Just hit reply and it reaches us.";

const FONT = "Arial,Helvetica,sans-serif";

export function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/**
 * The page around a message. `body` is HTML built from the helpers below;
 * `preview` is the line inbox lists show beside the subject.
 */
export function layout(preview: string, body: string): string {
  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light"><title>GradeLume</title></head>
<body style="margin:0;padding:0;background:${BRAND.pageBg};font-family:${FONT};">
<div style="display:none;max-height:0;overflow:hidden;">${escapeHtml(preview)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${BRAND.pageBg};">
<tr><td align="center" style="padding:24px 12px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;background:#ffffff;border-radius:10px;overflow:hidden;border:1px solid ${BRAND.rule};">
<tr><td style="background:#ffffff;border-bottom:3px solid ${BRAND.mark};padding:24px 40px;text-align:center;">
<a href="${SITE_URL}" style="text-decoration:none;"><img src="${LOGO_URL}" width="200" height="47" alt="GradeLume" style="display:inline-block;border:0;width:200px;height:auto;max-width:100%;"></a>
</td></tr>
<tr><td style="padding:36px 40px;color:${BRAND.ink};font-size:16px;line-height:1.6;">${body}</td></tr>
<tr><td style="background:${BRAND.paper};border-top:1px solid ${BRAND.rule};padding:20px 40px;text-align:center;color:${BRAND.muted};font-size:12px;line-height:1.6;">
${escapeHtml(REPLY_NOTE)}<br>
GradeLume &middot; <a href="${SITE_URL}" style="color:${BRAND.muted};">${SITE_LABEL}</a>
</td></tr>
</table>
</td></tr>
</table>
</body></html>`;
}

/** The plain-text part's footer, matching layout(). */
export function textFooter(): string {
  return `\n\n--\n${REPLY_NOTE}\nGradeLume · ${SITE_LABEL}`;
}

export function heading(text: string): string {
  return `<h1 style="margin:0 0 16px;font-size:22px;line-height:1.3;color:${BRAND.ink};font-family:Georgia,'Times New Roman',serif;font-weight:bold;">${escapeHtml(text)}</h1>`;
}

/** A paragraph. `html` is trusted markup: escape anything a person typed before passing it. */
export function p(html: string): string {
  return `<p style="margin:0 0 14px;">${html}</p>`;
}

export function button(href: string, label: string): string {
  const url = escapeHtml(href);
  return `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:24px 0;"><tr><td style="border-radius:6px;background:${BRAND.mark};">
<a href="${url}" style="display:inline-block;padding:13px 26px;font-size:16px;font-weight:bold;color:#ffffff;text-decoration:none;border-radius:6px;font-family:${FONT};">${escapeHtml(label)}</a>
</td></tr></table>`;
}

/** The link written out, for clients that hide the button. */
export function fallbackLink(href: string): string {
  const url = escapeHtml(href);
  return `<p style="margin:0 0 14px;color:${BRAND.muted};font-size:13px;line-height:1.5;">If the button doesn't work, copy this link into your browser:<br><a href="${url}" style="color:${BRAND.markDeep};word-break:break-all;">${url}</a></p>`;
}

export function note(html: string): string {
  return `<p style="margin:18px 0 0;color:${BRAND.muted};font-size:13px;line-height:1.5;">${html}</p>`;
}

export function codeBlock(code: string): string {
  return `<div style="margin:22px 0;padding:14px 0;text-align:center;background:${BRAND.markTint};border-radius:6px;font-size:30px;letter-spacing:6px;font-weight:bold;font-family:'Courier New',monospace;color:${BRAND.ink};">${escapeHtml(code)}</div>`;
}

export type Rendered = { subject: string; html: string; text: string };

// ---------------------------------------------------------------- account emails

/**
 * Supabase's own verify address: what {{ .ConfirmationURL }} expands to in a
 * dashboard template. The auth server checks the token there, then sends the
 * person on to redirect_to, which it has already matched against the allowed
 * Redirect URLs. For this app's sign-in (PKCE) that lands on
 * /auth/callback?code=..., which trades the code for a session.
 */
export function confirmationUrl(supabaseUrl: string, tokenHash: string, type: string, redirectTo: string): string {
  const u = new URL(`${supabaseUrl.replace(/\/$/, "")}/auth/v1/verify`);
  u.searchParams.set("token", tokenHash);
  u.searchParams.set("type", type);
  if (redirectTo) u.searchParams.set("redirect_to", redirectTo);
  return u.toString();
}

/** The account email types Supabase Auth's Send Email hook can ask for. */
export const AUTH_EMAIL_TYPES = ["recovery", "signup", "invite", "magiclink", "email_change", "reauthentication"] as const;

/**
 * One account email. `link` is the verify address (empty only for
 * reauthentication, which is a code); `code` is the six-digit one-time code.
 */
export function renderAuthEmail(
  action: string,
  link: string,
  code: string,
  opts: { newEmail?: string; toCurrent?: boolean } = {},
): Rendered {
  const foot = textFooter();
  switch (action) {
    case "recovery":
      return {
        subject: "Reset your GradeLume password",
        html: layout("Choose a new password for your GradeLume account.", [
          heading("Reset your password"),
          p("We got a request to reset the password on your GradeLume account. Choose a new one with the button below."),
          button(link, "Choose a new password"),
          fallbackLink(link),
          note("The link works once, for one hour. Open it in the same browser you asked for it in. If you didn't ask to reset your password, you can ignore this email; your password won't change."),
        ].join("")),
        text: `Reset your GradeLume password\n\nWe got a request to reset the password on your GradeLume account. Open this link to choose a new one:\n\n${link}\n\nThe link works once, for one hour. Open it in the same browser you asked for it in. If you didn't ask to reset your password, you can ignore this email; your password won't change.${foot}`,
      };
    case "signup":
      return {
        subject: "Confirm your GradeLume account",
        html: layout("Confirm your email to finish setting up GradeLume.", [
          heading("Confirm your email"),
          p("Welcome to GradeLume. Confirm this address to finish setting up your account."),
          button(link, "Confirm my email"),
          fallbackLink(link),
          note("If you didn't create a GradeLume account, you can ignore this email."),
        ].join("")),
        text: `Confirm your GradeLume account\n\nWelcome to GradeLume. Open this link to confirm this address and finish setting up your account:\n\n${link}\n\nIf you didn't create a GradeLume account, you can ignore this email.${foot}`,
      };
    case "invite":
      return {
        subject: "You're invited to GradeLume",
        html: layout("Accept your invitation to GradeLume.", [
          heading("You're invited"),
          p("You've been invited to GradeLume. Accept the invitation to set up your account."),
          button(link, "Accept invitation"),
          fallbackLink(link),
          note("If you weren't expecting this, you can ignore this email."),
        ].join("")),
        text: `You're invited to GradeLume\n\nOpen this link to accept the invitation and set up your account:\n\n${link}\n\nIf you weren't expecting this, you can ignore this email.${foot}`,
      };
    case "magiclink":
      return {
        subject: "Your GradeLume sign-in link",
        html: layout("Sign in to GradeLume.", [
          heading("Sign in to GradeLume"),
          p("Use the button below to sign in."),
          button(link, "Sign in"),
          fallbackLink(link),
          ...(code ? [p("Or enter this code:"), codeBlock(code)] : []),
          note("The link works once, for one hour. If you didn't ask to sign in, you can ignore this email."),
        ].join("")),
        text: `Sign in to GradeLume\n\nOpen this link to sign in:\n\n${link}\n${code ? `\nOr enter this code: ${code}\n` : ""}\nIf you didn't ask to sign in, you can ignore this email.${foot}`,
      };
    case "email_change": {
      const target = opts.newEmail ? escapeHtml(opts.newEmail) : "a new address";
      const intro = opts.toCurrent
        ? `Someone asked to change the email on your GradeLume account to <strong>${target}</strong>. If that was you, confirm it from this address too.`
        : `Confirm <strong>${target}</strong> as the new email for your GradeLume account.`;
      return {
        subject: "Confirm your new GradeLume email",
        html: layout("Confirm the change of email on your GradeLume account.", [
          heading("Confirm your email change"),
          p(intro),
          button(link, "Confirm email change"),
          fallbackLink(link),
          note("If you didn't ask for this change, don't open the link. Reply to this email and we'll help."),
        ].join("")),
        text: `Confirm your new GradeLume email\n\n${intro.replace(/<[^>]+>/g, "").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'")}\n\n${link}\n\nIf you didn't ask for this change, don't open the link. Reply to this email and we'll help.${foot}`,
      };
    }
    case "reauthentication":
      return {
        subject: "Your GradeLume confirmation code",
        html: layout("Your GradeLume confirmation code.", [
          heading("Confirm it's you"),
          p("Enter this code in GradeLume to confirm the change to your account:"),
          codeBlock(code),
          note("The code works for one hour. If you didn't ask for it, you can ignore this email."),
        ].join("")),
        text: `Your GradeLume confirmation code: ${code}\n\nEnter it in GradeLume to confirm the change to your account. It works for one hour. If you didn't ask for it, you can ignore this email.${foot}`,
      };
    default: {
      // A type added later, or a security notice (no link, no code): still a
      // usable email, never a dead button.
      if (!link && !code)
        return {
          subject: "A change to your GradeLume account",
          html: layout("A change was made to your GradeLume account.", [
            heading("Your account was changed"),
            p("A change was just made to your GradeLume account's sign-in settings."),
            note("If this wasn't you, reply to this email right away and we'll help secure your account."),
          ].join("")),
          text: `A change was just made to your GradeLume account's sign-in settings.\n\nIf this wasn't you, reply to this email right away and we'll help secure your account.${foot}`,
        };
      return {
        subject: "Your GradeLume account",
        html: layout("A message about your GradeLume account.", [
          heading("Confirm with GradeLume"),
          link ? button(link, "Continue") + fallbackLink(link) : codeBlock(code),
          note("If you didn't ask for this, you can ignore this email."),
        ].join("")),
        text: `${link || `Your code: ${code}`}\n\nIf you didn't ask for this, you can ignore this email.${foot}`,
      };
    }
  }
}
