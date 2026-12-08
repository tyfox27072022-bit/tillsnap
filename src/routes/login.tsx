import { useState, type FormEvent } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { authClient, authEnabled } from "@/lib/auth/client";

export const Route = createFileRoute("/login")({ component: Login });

function formatAuthError(message: string | undefined, fallback: string): string {
  const detail = message?.trim() ?? "";
  if (/invalid origin/i.test(detail)) {
    return "This site address is not allowed to sign in yet. The site configuration needs updating.";
  }
  if (/already exists|already registered|user already exists/i.test(detail)) {
    return "An account with this email already exists. Sign in instead.";
  }
  if (/invalid (email|password)|email or password|invalid credentials|user not found|incorrect password/i.test(detail)) {
    return "That email or password is not right. If you are new, choose Need an account.";
  }
  return detail || fallback;
}

function Login() {
  const navigate = useNavigate();
  const [mode, setMode] = useState<"in" | "up">("in");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      if (mode === "up") {
        const normalizedEmail = email.trim().toLowerCase();
        const res = await authClient.signUp.email({
          email: normalizedEmail,
          password,
          name: name.trim() || normalizedEmail,
        });
        if (res.error) throw new Error(formatAuthError(res.error.message, "Could not create the account"));
      } else {
        const res = await authClient.signIn.email({ email: email.trim().toLowerCase(), password });
        if (res.error) {
          throw new Error(formatAuthError(res.error.message, "Could not sign in"));
        }
      }
      await navigate({ to: "/" });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Sign-in failed");
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="mx-auto grid min-h-screen max-w-md content-center px-5 py-12">
      <Link to="/" className="display flex items-center gap-2 text-5xl">
        <span className="mark scale-150" aria-hidden />
        TillSnap
      </Link>
      <p className="mt-2 text-muted">Managers and staff use the same sign-in. You pick your role after.</p>
      <Link to="/get" className="mt-3 text-sm font-semibold text-accent">
        Get the app on this phone
      </Link>
      {authEnabled ? (
        <form className="mt-6 space-y-2 rounded-xl border border-line bg-card p-4" onSubmit={submit}>
            <p className="font-semibold">{mode === "up" ? "Create an account" : "Sign in with email"}</p>
            {mode === "up" ? (
              <input
                className="w-full rounded-xl border border-line bg-paper px-3 py-3"
                placeholder="Your name"
                autoComplete="name"
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            ) : null}
            <input
              type="email"
              required
              className="w-full rounded-xl border border-line bg-paper px-3 py-3"
              placeholder="Email"
              autoComplete="email"
              autoCapitalize="none"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
            <input
              type="password"
              required
              minLength={mode === "up" ? 12 : 8}
              className="w-full rounded-xl border border-line bg-paper px-3 py-3"
              placeholder="Password"
              autoComplete={mode === "up" ? "new-password" : "current-password"}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
            {error ? <p className="text-sm text-danger">{error}</p> : null}
            <button type="submit" disabled={busy} className="w-full rounded-full bg-ink px-4 py-3 font-semibold text-paper">
              {busy ? "Please wait…" : mode === "up" ? "Create account" : "Sign in"}
            </button>
            <button
              type="button"
              className="w-full text-sm font-semibold text-accent"
              onClick={() => setMode(mode === "up" ? "in" : "up")}
            >
              {mode === "up" ? "Already have an account" : "Need an account"}
            </button>
          </form>
      ) : (
        <p className="mt-4 text-sm text-muted">Sign-in is disabled.</p>
      )}
    </main>
  );
}
