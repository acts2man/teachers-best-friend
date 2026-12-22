"use client";

import { useEffect } from "react";
import { strayAuthLinkTarget } from "@/lib/password-recovery";

/**
 * Sends an email link's code that landed on the home page (Supabase's fallback
 * when it refuses a redirect address) to /auth/callback,
 * which signs the person in and opens the reset page for a password-reset link
 * (lib/password-recovery.ts says when that happens). Renders nothing. Mounted
 * once at the root so it covers every page.
 */
export function RecoveryRedirect() {
  useEffect(() => {
    const target = strayAuthLinkTarget(window.location);
    if (target) window.location.replace(target);
  }, []);
  return null;
}
