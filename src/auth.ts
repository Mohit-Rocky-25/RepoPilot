import NextAuth from "next-auth";
import type { Provider } from "next-auth/providers";
import GitHub from "next-auth/providers/github";
import Google from "next-auth/providers/google";
import { authSecret } from "@/lib/authSecret";

const googleClientId = (process.env.AUTH_GOOGLE_ID || process.env.GOOGLE_CLIENT_ID || "").trim();
const googleClientSecret = (
  process.env.AUTH_GOOGLE_SECRET ||
  process.env.GOOGLE_CLIENT_SECRET ||
  ""
).trim();

const githubClientId = (process.env.AUTH_GITHUB_ID || process.env.GITHUB_CLIENT_ID || "").trim();
const githubClientSecret = (
  process.env.AUTH_GITHUB_SECRET ||
  process.env.GITHUB_CLIENT_SECRET ||
  ""
).trim();

const providers: Provider[] = [];

if (googleClientId && googleClientSecret) {
  providers.push(
    Google({
      clientId: googleClientId,
      clientSecret: googleClientSecret
    })
  );
}

if (githubClientId && githubClientSecret) {
  providers.push(
    GitHub({
      clientId: githubClientId,
      clientSecret: githubClientSecret,
      authorization: {
        params: {
          // Request zero private repository scopes so public users can trust the OAuth consent screen
          scope: "read:user"
        }
      }
    })
  );
}

export const { handlers, auth, signIn, signOut } = NextAuth({
  secret: authSecret(),
  trustHost: true,
  session: {
    strategy: "jwt"
  },
  pages: {
    signIn: "/login"
  },
  providers,
  callbacks: {
    async jwt({ token, account, profile }) {
      if (account?.provider === "github") {
        token.provider = "github";
        if (account.access_token) {
          token.githubAccessToken = account.access_token;
        }
        if (account.providerAccountId) {
          token.sub = `github:${account.providerAccountId}`;
        } else if (profile && "id" in profile && profile.id != null) {
          token.sub = `github:${String(profile.id)}`;
        }
      } else if (account?.provider === "google") {
        token.provider = "google";
        if (account.providerAccountId) {
          token.sub = `google:${account.providerAccountId}`;
        }
      }
      return token;
    },
    async session({ session, token }) {
      if (token.provider === "github" || token.provider === "google") {
        session.provider = token.provider;
      }
      if (session.user && token.sub) {
        session.user.id = token.sub;
      }
      session.hasGithubToken = Boolean(token.githubAccessToken);
      return session;
    }
  }
});
