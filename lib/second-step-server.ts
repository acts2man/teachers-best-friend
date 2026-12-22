import "server-only";
import { createClient } from "@/lib/supabase/server";
import { supabaseAdmin } from "./supabase-admin";
import { secondStep, type SecondStep } from "./second-step";

/** The administrator's email and where they are with the second sign-in step.
 * Throws when either half cannot be read: not knowing is not a yes. */
export async function adminSignIn(userId: string): Promise<{ email: string; step: SecondStep }> {
  const [{ data: found, error }, session] = await Promise.all([
    supabaseAdmin().auth.admin.getUserById(userId),
    createClient().then((c) => c.auth.getClaims()),
  ]);
  if (error || !found?.user) throw new Error("The administrator's sign-in could not be checked.");
  const claims = session.data?.claims;
  // The claims have to be this same person's.
  const step = secondStep(found.user.factors, claims?.sub === userId ? claims : null, Date.now());
  return { email: found.user.email ?? "", step };
}
