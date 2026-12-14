"use client";

import { FormEvent, useEffect, useState } from "react";
import Link from "next/link";
import { BookOpen, LoaderCircle, ShieldCheck } from "lucide-react";
import { createClient } from "@/lib/supabase/client";

/**
 * Where a password-reset email lands. The link goes through /auth/callback,
 * which trades its code for a signed-in session and sends the teacher here;
 * this page then sets the new password on that session.
 *
 * Without a session (the link expired, was used already, or was opened in a
 * different browser from the one that asked for it -- the code can only be
 * traded in that browser) there is nothing to change, so the page says so and
 * offers a new link instead of a form that would fail.
 */
export default function ResetPasswordPage() {
  const [ready, setReady] = useState<"checking" | "yes" | "no">("checking");
  const [password, setPassword] = useState("");
  const [again, setAgain] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let live = true;
    createClient()
      .auth.getUser()
      .then(({ data }) => live && setReady(data.user ? "yes" : "no"))
      .catch(() => live && setReady("no"));
    return () => {
      live = false;
    };
  }, []);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setError("");
    if (password !== again) {
      setError("The two passwords don’t match. Type the same new password in both boxes.");
      return;
    }
    setBusy(true);
    try {
      const { error: authError } = await createClient().auth.updateUser({ password });
      if (authError) throw authError;
      window.location.assign("/app");
    } catch (caught) {
      setError(
        caught instanceof Error
          ? caught.message
          : "We couldn’t change your password. Please try again.",
      );
      setBusy(false);
    }
  }

  return (
    <main className="auth-page">
      <section className="auth-story">
        <Link className="auth-brand" href="/">
          <span className="brand-mark">
            <img src="/brand/teacher-book.png" alt="" width="44" height="44" />
          </span>
          <span>
            a teacher’s<strong>best friend.</strong>
          </span>
        </Link>
        <div>
          <p className="eyebrow">YOUR PRIVATE TEACHING WORKSPACE</p>
          <h1>Back into your classroom.</h1>
          <p>Choose a new password, and you’ll go straight to your classes.</p>
        </div>
        <div className="auth-trust">
          <ShieldCheck size={19} />
          <span>Your classroom and documents stay private to your account.</span>
        </div>
      </section>
      <section className="auth-panel">
        <div className="auth-card">
          <span className="soft-icon">
            <BookOpen size={22} />
          </span>
          <p className="eyebrow">PASSWORD</p>
          <h2>Choose a new password</h2>
          {ready === "checking" && (
            <p className="auth-intro" role="status">
              <LoaderCircle className="spin" size={16} /> Checking your link…
            </p>
          )}
          {ready === "no" && (
            <>
              <p className="auth-message error" role="alert">
                This reset link has expired, was already used, or was opened in a different
                browser from the one you asked for it in. Ask for a new link, and open it in
                the same browser.
              </p>
              <Link className="action auth-submit" href="/login?mode=reset">
                Send a new link
              </Link>
            </>
          )}
          {ready === "yes" && (
            <form onSubmit={submit} className="form-stack auth-form">
              <label>
                New password
                <input
                  type="password"
                  autoComplete="new-password"
                  minLength={8}
                  required
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                />
              </label>
              <label>
                New password again
                <input
                  type="password"
                  autoComplete="new-password"
                  minLength={8}
                  required
                  value={again}
                  onChange={(event) => setAgain(event.target.value)}
                />
              </label>
              {error && <p className="auth-message error">{error}</p>}
              <button className="action auth-submit" disabled={busy} type="submit">
                {busy && <LoaderCircle className="spin" size={16} />}
                Save new password
              </button>
            </form>
          )}
        </div>
      </section>
    </main>
  );
}
