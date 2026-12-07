"use client";

import { useState, useTransition, type FormEvent } from "react";
import { signIn, signOut } from "next-auth/react";
import { useRouter } from "next/navigation";

export function GoogleSignInButton() {
  return (
    <button
      className="button button-primary"
      onClick={() => signIn("google", { redirectTo: "/" })}
      type="button"
    >
      Sign in with Google
    </button>
  );
}

export function LocalTestSignInForm({ defaultEmail }: { defaultEmail: string }) {
  const router = useRouter();
  const [email, setEmail] = useState(defaultEmail);
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [isPending, startTransition] = useTransition();

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    startTransition(async () => {
      const result = await signIn("local-test", {
        email,
        password,
        redirect: false,
      });
      if (!result || result.error) {
        setError("The configured local test email or password did not match.");
        return;
      }
      router.replace("/");
    });
  }

  return (
    <form className="local-test-login" onSubmit={handleSubmit}>
      <h2>Local development sign-in</h2>
      <label className="access-control-field">
        Dev email
        <input
          autoComplete="username"
          onChange={(event) => setEmail(event.target.value)}
          required
          type="email"
          value={email}
        />
      </label>
      <label className="access-control-field">
        Dev password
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
        {isPending ? "Signing in…" : "Sign in with dev account"}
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
