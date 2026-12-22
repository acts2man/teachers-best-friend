import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { safeNext } from "@/lib/auth-messages";
import { siteUrl } from "@/lib/teacher-server";

export async function GET(request: Request) {
  const url = new URL(request.url);
  const code = url.searchParams.get("code");
  const next = safeNext(url.searchParams.get("next"));
  if (code) {
    const supabase = await createClient();
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    // The address the person is at, not request.url: behind Netlify that can be
    // an internal one, and the session just set belongs to this address.
    if (!error) return NextResponse.redirect(siteUrl(request, next));
  }
  return NextResponse.redirect(siteUrl(request, "/login?error=confirmation"));
}
