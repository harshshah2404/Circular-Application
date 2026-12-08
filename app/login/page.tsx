import type { Metadata } from "next";
import { connection } from "next/server";
import { GoogleSignInButton, TestSignInForm } from "@/components/auth/auth-buttons";

export const metadata: Metadata = { title: "Sign in" };

export default async function LoginPage() {
  await connection();
  const uatEmail = process.env.AUTH_UAT_EMAIL;
  const localEmail = process.env.AUTH_DEV_EMAIL;
  const googleSignInConfigured = Boolean(
    process.env.AUTH_GOOGLE_ID && process.env.AUTH_GOOGLE_SECRET,
  );
  const uatSignInConfigured = process.env.APP_ENVIRONMENT === "uat"
    && process.env.AUTH_ENABLE_UAT_LOGIN === "true"
    && Boolean(uatEmail && process.env.AUTH_UAT_PASSWORD);
  const localSignInConfigured = process.env.NODE_ENV === "development"
    && process.env.AUTH_ENABLE_DEV_LOGIN === "true"
    && Boolean(localEmail && process.env.AUTH_DEV_PASSWORD);

  return (
    <main className="login-page">
      <section className="section-card login-card">
        <span className="env-badge">Circular Textiles WMS</span>
        <h1>Sign in to continue</h1>
        <p className="muted">Use a configured account to access the warehouse management system.</p>
        {googleSignInConfigured ? <GoogleSignInButton /> : null}
        {uatSignInConfigured && uatEmail
          ? <TestSignInForm
              defaultEmail={uatEmail}
              environmentLabel="UAT"
              providerId="uat-test"
            />
          : null}
        {localSignInConfigured && localEmail
          ? <TestSignInForm
              defaultEmail={localEmail}
              environmentLabel="local development"
              providerId="local-test"
            />
          : null}
        {!googleSignInConfigured && !uatSignInConfigured && !localSignInConfigured
          ? <p className="muted">No sign-in method is configured in this environment.</p>
          : null}
      </section>
    </main>
  );
}
