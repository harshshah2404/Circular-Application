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

export function TestSignInForm({
  defaultEmail,
  environmentLabel,
  providerId,
}: {
  defaultEmail: string;
  environmentLabel: string;
  providerId: "local-test" | "uat-test";
}) {
  const router = useRouter();
  const [email, setEmail] = useState(defaultEmail);
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [isPending, startTransition] = useTransition();

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    startTransition(async () => {
      const result = await signIn(providerId, {
        email,
        password,
        redirect: false,
      });
      if (!result || result.error) {
        setError("The configured test email or password did not match.");
        return;
      }
      router.replace("/");
    });
  }

  return (
    <form className="local-test-login" onSubmit={handleSubmit}>
      <h2>{environmentLabel} sign-in</h2>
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
        {isPending ? "Signing in…" : `Sign in with ${environmentLabel} account`}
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
