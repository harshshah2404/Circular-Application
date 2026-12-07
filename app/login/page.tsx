import type { Metadata } from "next";
import { GoogleSignInButton, LocalTestSignInForm } from "@/components/auth/auth-buttons";

export const metadata: Metadata = { title: "Sign in" };

export default function LoginPage() {
  return (
    <main className="login-page">
      <section className="section-card login-card">
        <span className="env-badge">Circular Textiles WMS</span>
        <h1>Sign in to continue</h1>
        <p className="muted">Use your Google account to access the warehouse management system.</p>
        {process.env.AUTH_GOOGLE_ID && process.env.AUTH_GOOGLE_SECRET
          ? <GoogleSignInButton />
          : <p className="muted">Google sign-in is not configured in this environment.</p>}
        {process.env.NODE_ENV === "development"
          && process.env.AUTH_ENABLE_DEV_LOGIN === "true"
          && process.env.AUTH_DEV_EMAIL
          && process.env.AUTH_DEV_PASSWORD
          ? <LocalTestSignInForm defaultEmail={process.env.AUTH_DEV_EMAIL} />
          : null}
      </section>
    </main>
  );
}
