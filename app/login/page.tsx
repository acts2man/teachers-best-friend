"use client";

import { FormEvent, useEffect, useState } from "react";
import Link from "next/link";
import {
  BarChart3,
  BookOpen,
  Cpu,
  LoaderCircle,
  Lock,
  ShieldCheck,
  Users,
} from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { authMessage, safeNext } from "@/lib/auth-messages";
import { currentSchoolYear, schoolYearLabel, schoolYearOptions } from "@/lib/school-year";

const ADMIN_HOME = "/admin";


function wantsAdmin(search: string) {
  const next = new URLSearchParams(search).get("next") ?? "";
  return next === ADMIN_HOME || next.startsWith(`${ADMIN_HOME}/`);
}

export default function LoginPage() {
  const [admin, setAdmin] = useState(false);
  // "reset": the forgot-password form (email only). There was no way back into
  // an account whose password was forgotten.
  const [mode, setMode] = useState<"signin" | "signup" | "reset">("signin");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  // Sign-up only: the school year the workspace starts in (lib/school-year.ts).
  const [schoolYear, setSchoolYear] = useState(() => currentSchoolYear());
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  // A reset link was just sent. The button rests so a second click can't
  // send another by accident: each request replaces the browser's half of the
  // link, so the first email's link then fails -- and opening that one first
  // breaks the second too. Only this page's state: a reload, another tab or
  // "Send another link" can still send a second one, which is why the message
  // says to use only the newest email.
  const [sent, setSent] = useState(false);

  // The admin variant is chosen by the URL (?next=/admin) so the landing
  // page and the admin gate can both deep-link straight to it.
  //
  // ?mode=signup opens straight on "create account". /signup sends teachers
  // here with it, so someone who pressed "Start free" is not asked to find the
  // toggle before they can do the thing they just clicked.
  useEffect(() => {
    const search = window.location.search;
    setAdmin(wantsAdmin(search));
    const params = new URLSearchParams(search);
    if (params.get("mode") === "signup" && !wantsAdmin(search)) setMode("signup");
    if (params.get("mode") === "reset" && !wantsAdmin(search)) setMode("reset");
    // /auth/callback sends a link that could not be used here
    // (?error=confirmation). Nothing read it, so a teacher whose confirm or
    // reset link had expired -- or was opened in another browser than the one
    // they signed up in -- landed on a blank sign-in form with no idea why.
    if (params.get("error") === "confirmation")
      setError(
        wantsAdmin(search)
          ? "That email link didn’t work. It may have expired, or been opened in a different browser from the one you started in. Try signing in, or choose “Forgot your password?” below for a new link."
          : "That email link didn’t work. It may have expired, or been opened in a different browser from the one you started in. If you were confirming a new account, try signing in — it may already be confirmed. If you were resetting your password, choose “Forgot your password?” below for a new link.",
      );
  }, []);

  function switchToAdmin() {
    setAdmin(true);
    setMode("signin");
    setError("");
    setMessage("");
    window.history.replaceState(null, "", `/login?next=${ADMIN_HOME}`);
  }

  function switchToTeacher() {
    setAdmin(false);
    setError("");
    setMessage("");
    window.history.replaceState(null, "", "/login");
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const supabase = createClient();
      const next = admin
        ? ADMIN_HOME
        : safeNext(new URLSearchParams(window.location.search).get("next"));
      if (!admin && mode === "reset") {
        const { error: authError } = await supabase.auth.resetPasswordForEmail(email, {
          redirectTo: `${window.location.origin}/auth/callback?next=${encodeURIComponent("/reset-password")}`,
        });
        if (authError) throw authError;
        // The same words whether or not the address has an account, so the
        // form does not tell a stranger who has one.
        setMessage(
          "If an account uses that email, a link to choose a new password is on its way. Open it in this same browser. If you ask for another, only the newest email’s link will work.",
        );
        setSent(true);
        return;
      }
      if (admin || mode === "signin") {
        const { error: authError } = await supabase.auth.signInWithPassword({
          email,
          password,
        });
        if (authError) throw authError;
        window.location.assign(next);
        return;
      }

      const { data, error: authError } = await supabase.auth.signUp({
        email,
        password,
        options: {
          emailRedirectTo: `${window.location.origin}/auth/callback?next=${encodeURIComponent(next)}`,
          // Read once, when the workspace is first made (GET /api/workspace).
          data: { school_year: schoolYear },
        },
      });
      if (authError) throw authError;
      if (data.session) window.location.assign(next);
      else
        setMessage(
          "Check your email to confirm your account, then return here to sign in.",
        );
    } catch (caught) {
      setError(authMessage(caught, "We couldn’t complete that sign-in request."));
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className={admin ? "auth-page is-admin" : "auth-page"}>
      <section className="auth-story">
        <Link className="auth-brand" href="/">
          <span className="brand-mark">
            <img src="/brand/teacher-book.png" alt="" width="44" height="44" />
          </span>
          <span>
            a teacher’s<strong>best friend.</strong>
          </span>
        </Link>
        {admin ? (
          <div>
            <p className="eyebrow">OPERATIONS CONSOLE</p>
            <h1>Every scan, every cost, every account. One place.</h1>
            <p>
              Watch AI spend against the one-cent target, manage teacher
              accounts, and choose which model handles each kind of work.
            </p>
          </div>
        ) : (
          <div>
            <p className="eyebrow">YOUR PRIVATE TEACHING WORKSPACE</p>
            <h1>Turn student work into the next right lesson.</h1>
            <p>
              Check alignment, review answers with confidence, and move directly
              into focused reteaching.
            </p>
          </div>
        )}
        <div className="auth-trust">
          <ShieldCheck size={19} />
          <span>
            {admin
              ? "Admin access is verified on the server for every page and action."
              : "Your classroom and documents stay private to your account."}
          </span>
        </div>
      </section>
      <section className="auth-panel">
        <div className={admin ? "auth-card auth-card-admin" : "auth-card"}>
          {admin ? (
            <div className="auth-admin-head">
              <span className="soft-icon">
                <ShieldCheck size={22} />
              </span>
              <span className="auth-admin-pill">
                <Lock size={11} />
                Restricted access
              </span>
            </div>
          ) : (
            <span className="soft-icon">
              <BookOpen size={22} />
            </span>
          )}
          <p className="eyebrow">{admin ? "ADMIN DASHBOARD" : "WELCOME"}</p>
          <h2>
            {admin
              ? "Sign in as an administrator"
              : mode === "signin"
                ? "Open your classroom"
                : mode === "reset"
                  ? "Reset your password"
                  : "Create your account"}
          </h2>
          <p className="auth-intro">
            {admin
              ? "Use the same email and password as your teaching account. Admin access is attached to approved accounts, so there’s nothing extra to set up."
              : mode === "signin"
                ? "Sign in to continue where you left off."
                : mode === "reset"
                  ? "Enter your account’s email and we’ll send you a link to choose a new password."
                  : "Start with a secure personal teaching workspace."}
          </p>
          <form onSubmit={submit} className="form-stack auth-form">
            <label>
              Email
              <input
                type="email"
                autoComplete="email"
                required
                value={email}
                onChange={(event) => setEmail(event.target.value)}
              />
            </label>
            {(admin || mode !== "reset") && (
            <label>
              Password
              <input
                type="password"
                autoComplete={
                  admin || mode === "signin"
                    ? "current-password"
                    : "new-password"
                }
                minLength={8}
                required
                value={password}
                onChange={(event) => setPassword(event.target.value)}
              />
            </label>
            )}
            {!admin && mode === "signup" && (
              <label>
                School year
                <select
                  value={schoolYear}
                  onChange={(event) => setSchoolYear(Number(event.target.value))}
                >
                  {schoolYearOptions().map((y) => (
                    <option key={y} value={y}>
                      {schoolYearLabel(y)}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {error && <p className="auth-message error">{error}</p>}
            {message && <p className="auth-message success">{message}</p>}
            <button
              className="action auth-submit"
              disabled={busy || (!admin && mode === "reset" && sent)}
              type="submit"
            >
              {busy && <LoaderCircle className="spin" size={16} />}
              {admin
                ? "Open the admin dashboard"
                : mode === "signin"
                  ? "Sign in"
                  : mode === "reset"
                    ? sent
                      ? "Link sent"
                      : "Send reset link"
                    : "Create account"}
            </button>
          </form>
          {admin ? (
            <>
              <ul className="auth-admin-facts" aria-label="What the admin dashboard includes">
                <li>
                  <BarChart3 size={14} />
                  Usage &amp; cost
                </li>
                <li>
                  <Users size={14} />
                  Teacher accounts
                </li>
                <li>
                  <Cpu size={14} />
                  AI pipeline
                </li>
              </ul>
              {/* An admin account is a teacher account, so its password resets
                  through the teacher form. */}
              <button
                className="auth-switch"
                type="button"
                onClick={() => {
                  setAdmin(false);
                  setMode("reset");
                  setSent(false);
                  setError("");
                  setMessage("");
                  window.history.replaceState(null, "", "/login?mode=reset");
                }}
              >
                Forgot your password?
              </button>
              <button
                className="auth-switch"
                type="button"
                onClick={switchToTeacher}
              >
                Not an administrator? Sign in to your classroom
              </button>
            </>
          ) : (
            <>
              {mode === "reset" && sent && (
                <button
                  className="auth-switch"
                  type="button"
                  onClick={() => {
                    setSent(false);
                    setMessage("");
                  }}
                >
                  Didn’t get it? Send another link
                </button>
              )}
              {mode === "signin" && (
                <button
                  className="auth-switch"
                  type="button"
                  onClick={() => {
                    setMode("reset");
                    setSent(false);
                    setError("");
                    setMessage("");
                  }}
                >
                  Forgot your password?
                </button>
              )}
              <button
                className="auth-switch"
                type="button"
                onClick={() => {
                  setMode(mode === "signin" ? "signup" : "signin");
                  setError("");
                  setMessage("");
                }}
              >
                {mode === "signin"
                  ? "New here? Create an account"
                  : mode === "reset"
                    ? "Remembered it? Sign in"
                    : "Already have an account? Sign in"}
              </button>
              <Link
                className="auth-switch auth-switch-admin"
                href={`/login?next=${ADMIN_HOME}`}
                prefetch={false}
                onClick={(event) => {
                  event.preventDefault();
                  switchToAdmin();
                }}
              >
                <ShieldCheck size={13} />
                Administrator? Sign in to the admin dashboard
              </Link>
            </>
          )}
        </div>
      </section>
    </main>
  );
}
