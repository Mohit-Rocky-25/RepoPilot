import NextAuth from "next-auth";
import GitHub from "next-auth/providers/github";
import Google from "next-auth/providers/google";

export const { handlers, auth, signIn, signOut } = NextAuth({
  secret: process.env.AUTH_SECRET || "repopilot-dev-fallback-secret-change-in-production",
  trustHost: true,
  session: {
    strategy: "jwt"
  },
  pages: {
    signIn: "/login"
  },
  providers: [
    Google({
      clientId: process.env.AUTH_GOOGLE_ID || process.env.GOOGLE_CLIENT_ID || "",
      clientSecret: process.env.AUTH_GOOGLE_SECRET || process.env.GOOGLE_CLIENT_SECRET || ""
    }),
    GitHub({
      clientId: process.env.AUTH_GITHUB_ID || process.env.GITHUB_CLIENT_ID || "",
      clientSecret: process.env.AUTH_GITHUB_SECRET || process.env.GITHUB_CLIENT_SECRET || "",
      authorization: {
        params: {
          // Request zero private repository scopes so public users can trust the OAuth consent screen
          scope: "read:user"
        }
      }
    })
  ],
  callbacks: {
    async jwt({ token, account }) {
      if (account?.provider === "github") {
        token.provider = "github";
        if (account.access_token) {
          token.githubAccessToken = account.access_token;
        }
      } else if (account?.provider === "google") {
        token.provider = "google";
      }
      return token;
    },
    async session({ session, token }) {
      if (token.provider === "github" || token.provider === "google") {
        session.provider = token.provider;
      }
      session.hasGithubToken = Boolean(token.githubAccessToken);
      return session;
    }
  }
});
