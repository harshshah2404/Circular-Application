import NextAuth from "next-auth";
import Credentials from "next-auth/providers/credentials";
import Google from "next-auth/providers/google";

const isLocalTestLoginEnabled =
  process.env.NODE_ENV === "development"
  && process.env.AUTH_ENABLE_DEV_LOGIN === "true";
const googleOAuthConfigured = Boolean(
  process.env.AUTH_GOOGLE_ID && process.env.AUTH_GOOGLE_SECRET,
);

export const { handlers, auth, signIn, signOut } = NextAuth({
  providers: [
    ...(googleOAuthConfigured
      ? [
          Google({
            clientId: process.env.AUTH_GOOGLE_ID,
            clientSecret: process.env.AUTH_GOOGLE_SECRET,
          }),
        ]
      : []),
    ...(isLocalTestLoginEnabled
      ? [
          Credentials({
            id: "local-test",
            name: "Local test account",
            credentials: {
              email: { label: "Dev email", type: "email" },
              password: { label: "Dev password", type: "password" },
            },
            async authorize(credentials) {
              const configuredEmail = process.env.AUTH_DEV_EMAIL?.trim().toLowerCase();
              const configuredPassword = process.env.AUTH_DEV_PASSWORD;
              const suppliedEmail = typeof credentials.email === "string"
                ? credentials.email.trim().toLowerCase()
                : "";
              const suppliedPassword = typeof credentials.password === "string"
                ? credentials.password
                : "";

              if (
                process.env.NODE_ENV !== "development"
                || process.env.AUTH_ENABLE_DEV_LOGIN !== "true"
                || !configuredEmail
                || !configuredPassword
                || suppliedEmail !== configuredEmail
                || suppliedPassword !== configuredPassword
              ) {
                return null;
              }

              return { id: configuredEmail, email: configuredEmail, name: "Local test account" };
            },
          }),
        ]
      : []),
  ],
  callbacks: {
    async signIn({ account, profile }) {
      if (account?.type === "credentials") {
        return isLocalTestLoginEnabled;
      }
      return account?.provider === "google" && profile?.email_verified === true;
    },
    session({ session }) {
      if (session.user) session.user.role = "Unauthorized";
      return session;
    },
  },
});
