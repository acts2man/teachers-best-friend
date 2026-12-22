import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { safeNext } from "@/lib/auth-messages";
import { siteUrl } from "@/lib/teacher-server";
import { failedLinkTarget, isRecoverySession } from "@/lib/password-recovery";

export async function GET(request: Request) {
  const url = new URL(request.url);
  const code = url.searchParams.get("code");
  const next = safeNext(url.searchParams.get("next"));
  if (code) {
    const supabase = await createClient();
    const { data, error } = await supabase.auth.exchangeCodeForSession(code);
    // The address the person is at, not request.url: behind Netlify that can be
    // an internal one, and the session just set belongs to this address.
    // A password-reset link always opens the reset page, even if `next` was
    // lost on the way (lib/password-recovery.ts).
    if (!error)
      return NextResponse.redirect(
        siteUrl(request, isRecoverySession(data.session?.access_token) ? "/reset-password" : next),
      );
  }
  // No code (Supabase sends ?error=...&error_code=otp_expired for a used or
  // expired link) or one that could not be traded.
  return NextResponse.redirect(siteUrl(request, failedLinkTarget(next)));
}
