import type { Metadata } from "next";
import { connection } from "next/server";
import { AccessControlSignInForm, GoogleSignInButton } from "@/components/auth/auth-buttons";

export const metadata: Metadata = { title: "Sign in" };

export default async function LoginPage() {
  await connection();
  const googleSignInConfigured = Boolean(
    process.env.AUTH_GOOGLE_ID && process.env.AUTH_GOOGLE_SECRET,
  );

  return (
    <main className="login-page">
      <section className="section-card login-card">
        <span className="env-badge">Circular Textiles WMS</span>
        <h1>Sign in to continue</h1>
        <p className="muted">Use Google or an email and password listed in Access_Control.</p>
        <GoogleSignInButton isConfigured={googleSignInConfigured} />
        <AccessControlSignInForm defaultEmail="" />
      </section>
    </main>
  );
}
