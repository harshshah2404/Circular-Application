import type { NextAuthConfig } from "next-auth";

const authConfig = {
  providers: [],
  callbacks: {
    async signIn({ account, profile }) {
      if (account?.type === "credentials") {
        return account.provider === "access-control";
      }
      return account?.provider === "google" && profile?.email_verified === true;
    },
    session({ session }) {
      if (session.user) session.user.role = "Unauthorized";
      return session;
    },
  },
} satisfies NextAuthConfig;

export default authConfig;
