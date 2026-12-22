import "server-only";
import { redirect } from "next/navigation";
import { supabaseAdmin } from "./supabase-admin";
import { owner, HttpError } from "@/lib/teacher-server";
import { adminSignIn } from "./second-step-server";
import type { SecondStep } from "./second-step";

const CODE_NEEDED = "Enter the code from your phone first, at gradelume.com/two-step.";

/**
 * ONE INTEGRATION POINT.
 * Replace the body of getSessionUserId() with the app's existing
 * server-side session lookup — the same helper app/api/analyze/route.ts
 * uses to identify the signed-in owner. It should return the auth user's
 * UUID, or null when nobody is signed in.
 */
async function getSessionUserId(): Promise<string | null> {
  // owner() is the app's server-side session lookup (lib/teacher-server.ts),
  // the same helper the API routes use to identify the signed-in teacher.
  // It throws an HttpError (401) when nobody is signed in.
  try {
    return await owner();
  } catch (error) {
    if (error instanceof HttpError) return null;
    throw error;
  }
}

export type AdminIdentity = { id: string; email: string; secondStep: SecondStep };

/**
 * ONLY for the page that turns sign-in codes on and asks for them
 * (app/two-step). Everything else uses requireAdmin() or one of the others.
 * Lets in whoever can be asked for a code: administrators, app managers, and
 * anyone who has one turned on, so a former administrator can turn it off.
 */
export async function requireCodeHolder(): Promise<AdminIdentity> {
  const userId = await getSessionUserId();
  if (!userId) redirect("/login?next=/admin");
  const [who, admin, manager] = await Promise.all([
    adminSignIn(userId),
    supabaseAdmin().rpc("is_admin", { p_user: userId }),
    supabaseAdmin().rpc("can_impersonate", { p_user: userId }),
  ]);
  if (admin.data !== true && manager.data !== true && who.step === "off") redirect("/");
  return { id: userId, email: who.email, secondStep: who.step };
}

/**
 * Call FIRST in every admin page and server action, before anything is read.
 * tests/admin-pages-gate.test.mjs fails if a page under app/admin does not.
 * Redirects non-admins away. The check is the database's is_admin()
 * function, so a user cannot become admin by editing their own profile —
 * the profiles trigger blocks self-writes to that column.
 * An administrator who has turned on the second sign-in step and has not
 * entered a code in the last twelve hours is sent to do that first.
 */
export async function requireAdmin(): Promise<AdminIdentity> {
  const userId = await getSessionUserId();
  if (!userId) redirect("/login?next=/admin");

  const { data: ok, error } = await supabaseAdmin().rpc("is_admin", { p_user: userId });
  if (error || !ok) redirect("/");

  const { email, step } = await adminSignIn(userId);
  if (step === "needed") redirect("/two-step");
  return { id: userId, email, secondStep: step };
}

/**
 * The same gate as requireAdmin(), for API routes.
 *
 * requireAdmin() calls redirect(), which is right for a page load and wrong
 * for a fetch. redirect() throws NEXT_REDIRECT; a route handler's try/catch
 * catches it like any other error and apiError() maps an unrecognised throw to
 * a 503 "We couldn't complete that request." So a signed-out caller and a
 * teacher who is simply not an admin both got an outage message, and a run of
 * them in the logs would read as the site being down rather than as the gate
 * doing its job.
 *
 * Nothing leaks either way -- the throw happens before anything is read -- but
 * "you are not allowed" and "we are broken" are not interchangeable, least of
 * all in what an operator sees at three in the morning.
 *
 * Same shape as requireAppManagerId() below, which has always done this
 * correctly; this is the missing half of that pair, not a new idea.
 */
export async function requireAdminApi(): Promise<AdminIdentity> {
  const userId = await getSessionUserId();
  if (!userId) throw new HttpError(401, "Please sign in.");

  const db = supabaseAdmin();
  const { data: ok, error } = await db.rpc("is_admin", { p_user: userId });
  if (error || !ok)
    throw new HttpError(403, "That’s only available to administrators.");

  const { email, step } = await adminSignIn(userId);
  if (step === "needed") throw new HttpError(403, CODE_NEEDED);
  return { id: userId, email, secondStep: step };
}

/**
 * Call at the top of any page or action that starts/manages
 * impersonation. Requires admin or app-manager on an active account — the database
 * function re-checks can_impersonate() itself on every call, this is the redirect
 * for a nicer page-load experience.
 */
export async function requireAppManager(): Promise<AdminIdentity> {
  const admin = await requireAdmin();
  const db = supabaseAdmin();
  const { data: ok, error } = await db.rpc("can_impersonate", {
    p_user: admin.id,
  });
  if (error || !ok) redirect("/admin");
  return admin;
}

/**
 * The same gate as requireAppManager(), for API routes. Redirecting is the
 * right answer for a page load and the wrong one for a fetch — the browser
 * would follow it and hand the caller an HTML page where it expected JSON.
 * Throws an HttpError that apiError() renders as a normal JSON failure.
 */
export async function requireAppManagerId(): Promise<string> {
  const userId = await getSessionUserId();
  if (!userId) throw new HttpError(401, "Sign in first.");
  const { data: ok, error } = await supabaseAdmin().rpc("can_impersonate", {
    p_user: userId,
  });
  if (error || !ok)
    throw new HttpError(403, "Your account can’t view other accounts.");
  if ((await adminSignIn(userId)).step === "needed") throw new HttpError(403, CODE_NEEDED);
  return userId;
}

/**
 * Non-redirecting check for conditionally showing app-manager-only UI
 * (the "View this account" button). The real gate is requireAppManager()
 * inside the server action itself — this is display-only.
 */
export async function currentIsAppManager(): Promise<boolean> {
  try {
    const userId = await getSessionUserId();
    if (!userId) return false;
    const { data, error } = await supabaseAdmin().rpc("can_impersonate", {
      p_user: userId,
    });
    return !error && Boolean(data);
  } catch {
    return false;
  }
}

/**
 * Whether to show the "Grant app manager" button. Narrower than
 * currentIsAppManager(): any admin may view an account, but the database lets
 * only an app manager make another one (admin_set_app_manager), so an admin who
 * is not one saw a button that always failed. Display-only, like the above.
 */
export async function currentCanGrantAppManager(): Promise<boolean> {
  try {
    const userId = await getSessionUserId();
    if (!userId) return false;
    const { data, error } = await supabaseAdmin().rpc("is_app_manager", {
      p_user: userId,
    });
    return !error && Boolean(data);
  } catch {
    return false;
  }
}
