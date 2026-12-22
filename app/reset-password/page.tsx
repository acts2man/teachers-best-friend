"use client";

import { FormEvent, useEffect, useState } from "react";
import Link from "next/link";
import { BookOpen, LoaderCircle, ShieldCheck } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { authMessage } from "@/lib/auth-messages";
import { BrandLogo } from "@/components/brand-logo";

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
  // "error": the check itself failed (offline, a server hiccup) -- not the
  // same as an expired link, so not worded as one.
  const [ready, setReady] = useState<"checking" | "yes" | "no" | "error">("checking");
  const [password, setPassword] = useState("");
  const [again, setAgain] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  // An administrator with sign-in codes turned on: Supabase changes the
  // password only once the code has been entered too.
  const [needsCode, setNeedsCode] = useState(false);
  const [code, setCode] = useState("");

  useEffect(() => {
    let live = true;
    // /auth/callback sends a reset link it could not use here
    // (RESET_LINK_INVALID): say so, even if this browser is signed in.
    const linkFailed = new URLSearchParams(window.location.search).get("link") === "invalid";
    createClient()
      .auth.getUser()
      .then(({ data, error }) => {
        if (!live) return;
        if (linkFailed) setReady("no");
        else if (data.user) setReady("yes");
        // No session, or one Supabase refuses: the link is no good here.
        else if (
          !error ||
          error.name === "AuthSessionMissingError" ||
          ((error.status ?? 0) >= 400 && (error.status ?? 0) < 500)
        )
          setReady("no");
        else setReady("error");
      })
      .catch(() => live && setReady("error"));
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
      const { auth } = createClient();
      if (needsCode) {
        const { data, error: listError } = await auth.mfa.listFactors();
        if (listError) throw listError;
        const phone = data.totp[0];
        if (phone) {
          const { error: wrong } = await auth.mfa.challengeAndVerify({ factorId: phone.id, code: code.replace(/\s/g, "") });
          if (wrong) throw wrong;
        }
      }
      const { error: authError } = await auth.updateUser({ password });
      if (authError?.code === "insufficient_aal" && !needsCode) {
        setNeedsCode(true);
        setBusy(false);
        return;
      }
      if (authError) throw authError;
      window.location.assign("/app");
    } catch (caught) {
      setError(authMessage(caught, "We couldn’t change your password. Please try again."));
      setBusy(false);
    }
  }

  return (
    <main className="auth-page">
      <section className="auth-story">
        <Link className="auth-brand" href="/">
          <BrandLogo plate />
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
          {ready === "error" && (
            <>
              <p className="auth-message error" role="alert">
                We couldn’t check your reset link just now. Check your internet connection, then
                reload this page.
              </p>
              <button className="action auth-submit" type="button" onClick={() => window.location.reload()}>
                Try again
              </button>
            </>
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
              {needsCode && (
                <label>
                  Six-digit code from your phone
                  <input
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    required
                    autoFocus
                    value={code}
                    onChange={(event) => setCode(event.target.value)}
                  />
                </label>
              )}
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
