"use client";

import { FormEvent, useState } from "react";
import Link from "next/link";
import { LoaderCircle, ShieldCheck, Smartphone } from "lucide-react";
import { BrandLogo } from "@/components/brand-logo";
import { authMessage } from "@/lib/auth-messages";
import { SECOND_STEP_HOURS, type SecondStep } from "@/lib/second-step";
import { createClient } from "@/lib/supabase/client";

type Setup = { factorId: string; qr: string; secret: string };

export function TwoStep({ state, next }: { state: SecondStep; next: string }) {
  const [setup, setSetup] = useState<Setup | null>(null);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function attempt(work: () => Promise<void>, fallback: string) {
    setBusy(true);
    setError("");
    try {
      await work();
    } catch (caught) {
      setError(authMessage(caught, fallback));
      setBusy(false);
    }
  }

  const start = () =>
    attempt(async () => {
      const { mfa } = createClient().auth;
      // A set-up that was started and left would block a second one.
      const { data: had, error: listError } = await mfa.listFactors();
      if (listError) throw listError;
      for (const f of had.all.filter((f) => f.status !== "verified")) {
        const { error: gone } = await mfa.unenroll({ factorId: f.id });
        if (gone) throw gone;
      }
      const { data, error: enrollError } = await mfa.enroll({ factorType: "totp", issuer: "GradeLume" });
      if (enrollError) throw enrollError;
      setSetup({ factorId: data.id, qr: data.totp.qr_code, secret: data.totp.secret });
      setBusy(false);
    }, "We couldn’t start the set-up. Please try again.");

  const enter = (event: FormEvent) => {
    event.preventDefault();
    void attempt(async () => {
      const { mfa } = createClient().auth;
      let factorId = setup?.factorId;
      if (!factorId) {
        const { data, error: listError } = await mfa.listFactors();
        if (listError) throw listError;
        factorId = data.totp[0]?.id;
        if (!factorId) throw new Error("We couldn’t find your phone’s set-up. Reload this page and try again.");
      }
      const { error: wrong } = await mfa.challengeAndVerify({ factorId, code: code.replace(/\s/g, "") });
      if (wrong) {
        setCode("");
        throw wrong;
      }
      window.location.assign(next);
    }, "We couldn’t check that code. Please try again.");
  };

  const turnOff = () =>
    attempt(async () => {
      const { mfa } = createClient().auth;
      const { data, error: listError } = await mfa.listFactors();
      if (listError) throw listError;
      for (const f of data.all) {
        const { error: gone } = await mfa.unenroll({ factorId: f.id });
        if (gone) throw gone;
      }
      window.location.reload();
    }, "We couldn’t turn it off. Please try again.");

  const asking = state === "needed" || setup !== null;

  return (
    <main className="auth-page">
      <section className="auth-story">
        <Link className="auth-brand" href="/">
          <BrandLogo plate />
        </Link>
        <div>
          <p className="eyebrow">ADMIN AREA</p>
          <h1>A second lock on the admin area.</h1>
          <p>Your password, and then a code that only your phone can show.</p>
        </div>
        <div className="auth-trust">
          <ShieldCheck size={19} />
          <span>A stolen password alone can’t open the admin area.</span>
        </div>
      </section>
      <section className="auth-panel">
        <div className="auth-card">
          <span className="soft-icon">
            <Smartphone size={22} />
          </span>
          <p className="eyebrow">SIGN-IN CODE</p>
          <h2>
            {state === "needed" ? "Enter the code from your phone" : state === "ok" ? "Your sign-in code is on" : setup ? "Scan this with your phone" : "Turn on sign-in codes"}
          </h2>

          {state === "off" && !setup && (
            <>
              <p className="auth-intro">
                You need an authenticator app on your phone, such as Google Authenticator, Microsoft
                Authenticator or the iPhone’s Passwords app. It takes about a minute. Other devices
                signed in to your account with only a password will be signed out.
              </p>
              <button className="action auth-submit" type="button" disabled={busy} onClick={start}>
                {busy && <LoaderCircle className="spin" size={16} />}
                Set it up
              </button>
            </>
          )}

          {setup && (
            <>
              <p className="auth-intro" id="scan-steps">
                In your authenticator app, add an account and point the camera at this square. Then type
                the six numbers it shows.
              </p>
              {/* eslint-disable-next-line @next/next/no-img-element -- a data: picture made in the browser */}
              <img src={setup.qr} alt="Set-up code for your authenticator app" width={200} height={200} style={{ background: "#fff", padding: 8, borderRadius: 8, display: "block", margin: "0 auto" }} />
              <p className="auth-intro">
                Can’t scan it? Type this key into the app instead:{" "}
                <code style={{ overflowWrap: "anywhere" }}>{setup.secret}</code>
              </p>
            </>
          )}

          {asking && (
            <form onSubmit={enter} className="form-stack auth-form">
              <label>
                Six-digit code
                <input
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  pattern="\s*[0-9]{3}\s?[0-9]{3}\s*"
                  title="The six numbers your authenticator app shows"
                  required
                  autoFocus
                  aria-describedby={setup ? "scan-steps" : undefined}
                  value={code}
                  onChange={(event) => setCode(event.target.value)}
                />
              </label>
              <button className="action auth-submit" disabled={busy} type="submit">
                {busy && <LoaderCircle className="spin" size={16} />}
                {setup ? "Turn it on" : "Continue"}
              </button>
            </form>
          )}
          {state === "needed" && (
            <p className="auth-intro">
              Lost your phone? Another person who looks after GradeLume can turn this off for you. The
              steps are in the incident response plan.
            </p>
          )}

          {state === "ok" && (
            <>
              <p className="auth-intro">
                The admin area asks for a code every {SECOND_STEP_HOURS} hours. New phone? Turn it off here, then
                set it up again.
              </p>
              <button className="action auth-submit" type="button" disabled={busy} onClick={turnOff}>
                {busy && <LoaderCircle className="spin" size={16} />}
                Turn it off
              </button>
            </>
          )}

          {error && <p className="auth-message error" role="alert">{error}</p>}
          <p className="auth-intro">
            <Link href={state === "needed" ? "/app" : next} style={{ textDecoration: "underline" }}>{state === "needed" ? "Back to my classroom" : "Back to the admin area"}</Link>
          </p>
        </div>
      </section>
    </main>
  );
}
