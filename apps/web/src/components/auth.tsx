"use client";
import { useState, type FormEvent } from "react";
import { ArrowUpRight, Eye, EyeOff, House, ShieldCheck, Wallet, Users } from "lucide-react";
import { login, post } from "@/lib/api";
import type { User } from "@/lib/types";
import { Field, FormError, Spinner } from "./ui";

export function Auth({
  done,
  checking = false,
}: {
  done: (u: User) => void;
  checking?: boolean;
}) {
  const [register, setRegister] = useState(false),
    [recovering, setRecovering] = useState(false),
    [identifier, setIdentifier] = useState(""),
    [password, setPassword] = useState(""),
    [display, setDisplay] = useState(""),
    [email, setEmail] = useState("");
  const [error, setError] = useState(""),
    [notice, setNotice] = useState(""),
    [showPassword, setShowPassword] = useState(false),
    [busy, setBusy] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError("");
    setNotice("");
    try {
      if (recovering) {
        const result = await post<{ message: string }>("/auth/forgot-password", {
          email: email.trim(),
        });
        setNotice(result.message);
        return;
      }
      if (register) {
        await post("/auth/register", {
          username: `member_${crypto.randomUUID().replaceAll("-", "").slice(0, 12)}`,
          email: email.trim(),
          password,
          display_name: display,
        });
      }
      done(await login(register ? email.trim() : identifier, password));
    } catch (reason) {
      setError((reason as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="auth-layout">
      <section className="auth-story">
        <a className="brand light" href="/">
          <span className="brand-icon">
            <House size={23} />
          </span>
          RoomMate<span>Ledger</span>
        </a>
        <div className="auth-copy">
          <span className="eyebrow">SHARED SPACE. CLEAR BALANCES.</span>
          <h1>
            Less keeping score.
            <br />
            More living together.
          </h1>
          <p>
            A home for your household expenses. Split fairly, settle simply, and
            keep the little things between friends.
          </p>
          <div className="auth-illustration">
            <div className="illustration-icon">
              <Users size={58} />
            </div>
            <span className="float-card one">
              <Wallet size={20} /> Every paisa accounted for{" "}
              <ShieldCheck size={17} />
            </span>
            <span className="float-card two">
              <span className="teal-dot" /> A little more together
            </span>
          </div>
        </div>
        <p className="auth-footer">
          Built for shared homes. Made for peace of mind.
        </p>
      </section>
      <main className="auth-form-wrap">
        <div className="auth-form">
          <span className="eyebrow teal">YOUR HOME, IN BALANCE</span>
          <h2>
            {recovering
              ? "Reset your password."
              : register
                ? "Make yourself at home."
                : "Welcome back."}
          </h2>
          <p className="muted">
            {recovering
              ? "Enter the email address on your account and we’ll send a one-time link."
              : register
                ? "Create an account with your email, then create a room or accept an invitation. Your name can match another roommate."
                : "Sign in to see where things stand."}
          </p>
          {checking ? (
            <Spinner />
          ) : (
            <form onSubmit={submit} className="form-stack">
              <FormError error={error} />
              {notice && (
                <div className="alert success" role="status">
                  {notice}
                </div>
              )}
              <Field
                label={register || recovering ? "Email address" : "Username or email"}
              >
                <input
                  required
                  type={register || recovering ? "email" : "text"}
                  autoComplete={register || recovering ? "email" : "username"}
                  value={register || recovering ? email : identifier}
                  onChange={(event) =>
                    register || recovering
                      ? setEmail(event.target.value)
                      : setIdentifier(event.target.value)
                  }
                  placeholder={
                    register || recovering
                      ? "you@example.com"
                      : "Enter your username or email"
                  }
                />
              </Field>
              {register && (
                <Field label="Your name">
                  <input
                    required
                    autoComplete="name"
                    value={display}
                    onChange={(event) => setDisplay(event.target.value)}
                  />
                </Field>
              )}
              {!recovering && (
                <div className="field">
                  <label htmlFor="auth-password">
                    {register ? "Password (at least 6 characters)" : "Password"}
                  </label>
                  <div className="password-wrap">
                    <input
                      id="auth-password"
                      required
                      type={showPassword ? "text" : "password"}
                      minLength={register ? 6 : undefined}
                      autoComplete={register ? "new-password" : "current-password"}
                      value={password}
                      onChange={(event) => setPassword(event.target.value)}
                      placeholder="Enter your password"
                    />
                    <button
                      type="button"
                      className="password-toggle"
                      aria-label={showPassword ? "Hide password" : "Show password"}
                      onClick={() => setShowPassword((value) => !value)}
                    >
                      {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
                    </button>
                  </div>
                </div>
              )}
              <button className="button primary full" disabled={busy}>
                {busy
                  ? "Please wait…"
                  : recovering
                    ? "Send reset link"
                    : register
                      ? "Create account"
                      : "Sign in"}
                {!recovering && <ArrowUpRight size={18} />}
              </button>
              {!recovering && !register && (
                <button
                  type="button"
                  className="text-button"
                  onClick={() => {
                    setRecovering(true);
                    setEmail(identifier.includes("@") ? identifier : "");
                    setError("");
                    setNotice("");
                  }}
                >
                  Forgot password?
                </button>
              )}
              <button
                type="button"
                className="text-button"
                onClick={() => {
                  if (recovering) {
                    setRecovering(false);
                    setRegister(false);
                    setIdentifier(email);
                  } else {
                    setRegister((value) => !value);
                    setRecovering(false);
                  }
                  setError("");
                  setNotice("");
                }}
              >
                {recovering
                  ? "Back to sign in"
                  : register
                    ? "Already have an account? Sign in"
                    : "New here? Create an account"}
              </button>
              {register && (
                <p className="auth-recovery">
                  Your email is your sign-in name. Display names may be shared
                  by roommates.
                </p>
              )}
            </form>
          )}
          <div className="privacy-foot">
            <ShieldCheck size={16} /> Your personal expenses stay personal.
          </div>
        </div>
      </main>
    </div>
  );
}
