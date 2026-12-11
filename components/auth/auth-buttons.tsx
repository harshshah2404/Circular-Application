"use client";

import { useState, useTransition, type FormEvent } from "react";
import { signIn, signOut } from "next-auth/react";

export function GoogleSignInButton({ isConfigured }: { isConfigured: boolean }) {
  const [error, setError] = useState("");

  return (
    <>
      <button
        className="button button-primary"
        onClick={() => {
          setError("");
          if (!isConfigured) {
            setError("Google sign-in is not configured. Contact your administrator.");
            return;
          }
          void signIn("google", { redirectTo: "/" }).catch(() => {
            setError("Google sign-in could not be started. Check the OAuth configuration.");
          });
        }}
        type="button"
      >
        Sign in with Google
      </button>
      {error ? <p className="notice notice-error" role="alert">{error}</p> : null}
    </>
  );
}

export function AccessControlSignInForm({ defaultEmail }: { defaultEmail: string }) {
  const [email, setEmail] = useState(defaultEmail);
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [isPending, startTransition] = useTransition();

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    startTransition(async () => {
      try {
        const result = await signIn("access-control", {
          email,
          password,
          redirect: false,
        });
        if (!result || result.error) {
          setError("Email or password is incorrect, or the account is not listed in Access_Control.");
          return;
        }
        window.location.assign(result.url ?? new URL("/", window.location.href).toString());
      } catch {
        setError("Email and password sign-in could not be completed. Check the Google Sheets connection and try again.");
      }
    });
  }

  return (
    <form className="access-control-login" onSubmit={handleSubmit}>
      <h2>Email and password sign-in</h2>
      <label className="access-control-field">
        Email
        <input
          autoComplete="username"
          onChange={(event) => setEmail(event.target.value)}
          required
          type="email"
          value={email}
        />
      </label>
      <label className="access-control-field">
        Password
        <input
          autoComplete="current-password"
          onChange={(event) => setPassword(event.target.value)}
          required
          type="password"
          value={password}
        />
      </label>
      {error ? <p className="notice notice-error" role="alert">{error}</p> : null}
      <button className="button button-secondary" disabled={isPending} type="submit">
        {isPending ? "Signing in…" : "Sign in"}
      </button>
    </form>
  );
}

export function SignOutButton() {
  return (
    <button
      className="sign-out-button"
      onClick={() => signOut({ redirectTo: "/login" })}
      type="button"
    >
      Sign out
    </button>
  );
}
