import NextAuth from "next-auth";
import Credentials from "next-auth/providers/credentials";
import Google from "next-auth/providers/google";

const isLocalTestLoginEnabled =
  process.env.NODE_ENV === "development"
  && process.env.AUTH_ENABLE_DEV_LOGIN === "true";
const isUatTestLoginEnabled =
  process.env.APP_ENVIRONMENT === "uat"
  && process.env.AUTH_ENABLE_UAT_LOGIN === "true";
const googleOAuthConfigured = Boolean(
  process.env.AUTH_GOOGLE_ID && process.env.AUTH_GOOGLE_SECRET,
);

function fixedTestLoginProvider({
  id,
  name,
  emailLabel,
  passwordLabel,
  emailEnvironmentVariable,
  passwordEnvironmentVariable,
  isEnabled,
}: {
  id: string;
  name: string;
  emailLabel: string;
  passwordLabel: string;
  emailEnvironmentVariable: string;
  passwordEnvironmentVariable: string;
  isEnabled: boolean;
}) {
  return Credentials({
    id,
    name,
    credentials: {
      email: { label: emailLabel, type: "email" },
      password: { label: passwordLabel, type: "password" },
    },
    async authorize(credentials) {
      const configuredEmail = process.env[emailEnvironmentVariable]?.trim().toLowerCase();
      const configuredPassword = process.env[passwordEnvironmentVariable];
      const suppliedEmail = typeof credentials.email === "string"
        ? credentials.email.trim().toLowerCase()
        : "";
      const suppliedPassword = typeof credentials.password === "string"
        ? credentials.password
        : "";

      if (
        !isEnabled
        || !configuredEmail
        || !configuredPassword
        || suppliedEmail !== configuredEmail
        || suppliedPassword !== configuredPassword
      ) {
        return null;
      }

      return { id: configuredEmail, email: configuredEmail, name };
    },
  });
}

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
      ? [fixedTestLoginProvider({
          id: "local-test",
          name: "Local test account",
          emailLabel: "Dev email",
          passwordLabel: "Dev password",
          emailEnvironmentVariable: "AUTH_DEV_EMAIL",
          passwordEnvironmentVariable: "AUTH_DEV_PASSWORD",
          isEnabled: isLocalTestLoginEnabled,
        })]
      : []),
    ...(isUatTestLoginEnabled
      ? [fixedTestLoginProvider({
          id: "uat-test",
          name: "UAT test account",
          emailLabel: "UAT email",
          passwordLabel: "UAT password",
          emailEnvironmentVariable: "AUTH_UAT_EMAIL",
          passwordEnvironmentVariable: "AUTH_UAT_PASSWORD",
          isEnabled: isUatTestLoginEnabled,
        })]
      : []),
  ],
  callbacks: {
    async signIn({ account, profile }) {
      if (account?.type === "credentials") {
        if (account.provider === "local-test") return isLocalTestLoginEnabled;
        if (account.provider === "uat-test") return isUatTestLoginEnabled;
        return false;
      }
      return account?.provider === "google" && profile?.email_verified === true;
    },
    session({ session }) {
      if (session.user) session.user.role = "Unauthorized";
      return session;
    },
  },
});
