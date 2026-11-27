"use client";
import { useEffect, useState, type FormEvent } from "react";
import { Eye, EyeOff, House } from "lucide-react";
import { post } from "@/lib/api";
import { FormError } from "./ui";

export function PasswordReset() {
  const [token, setToken] = useState(""),
    [password, setPassword] = useState(""),
    [confirmation, setConfirmation] = useState("");
  const [error, setError] = useState(""),
    [complete, setComplete] = useState(false),
    [showPassword, setShowPassword] = useState(false),
    [busy, setBusy] = useState(false);

  useEffect(() => {
    setToken(new URLSearchParams(window.location.hash.slice(1)).get("token") || "");
  }, []);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setError("");
    if (!token) {
      setError("This reset link is missing its token. Request a new link and open it again.");
      return;
    }
    if (password !== confirmation) {
      setError("The passwords do not match.");
      return;
    }
    setBusy(true);
    try {
      await post("/auth/reset-password", { token, new_password: password });
      setComplete(true);
      window.history.replaceState(null, "", "/reset-password");
    } catch (reason) {
      setError((reason as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="reset-page">
      <section className="reset-card" aria-labelledby="reset-title">
        <a className="brand" href="/">
          <span className="brand-icon"><House size={22} /></span>
          RoomMate<span>Ledger</span>
        </a>
        <div>
          <span className="eyebrow teal">ACCOUNT RECOVERY</span>
          <h1 id="reset-title">{complete ? "Password updated." : "Choose a new password."}</h1>
        </div>
        <p>
          {complete
            ? "Your other signed-in devices have been signed out. You can now sign in with your new password."
            : "Use at least 6 characters. This one-time link expires after 30 minutes."}
        </p>
        {!complete && (
          <form className="form-stack" onSubmit={submit}>
            <FormError error={error} />
            <div className="field">
              <label htmlFor="reset-password">New password</label>
              <div className="password-wrap">
                <input
                  id="reset-password"
                  required
                  minLength={6}
                  maxLength={128}
                  autoComplete="new-password"
                  type={showPassword ? "text" : "password"}
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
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
            <div className="field">
              <label htmlFor="reset-confirm">Confirm new password</label>
              <input
                id="reset-confirm"
                required
                minLength={6}
                maxLength={128}
                autoComplete="new-password"
                type={showPassword ? "text" : "password"}
                value={confirmation}
                onChange={(event) => setConfirmation(event.target.value)}
              />
            </div>
            <button className="button primary full" disabled={busy || !token}>
              {busy ? "Updating password…" : "Update password"}
            </button>
            {!token && <small>Request a fresh password reset link from the sign-in page.</small>}
          </form>
        )}
        <a className="reset-back" href="/">Back to sign in</a>
      </section>
    </main>
  );
}
