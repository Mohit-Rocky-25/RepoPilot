import "next-auth";
import "next-auth/jwt";

export type AuthProviderName = "github" | "google";

declare module "next-auth" {
  interface Session {
    provider?: AuthProviderName;
    hasGithubToken?: boolean;
  }
}

declare module "next-auth/jwt" {
  interface JWT {
    provider?: AuthProviderName;
    githubAccessToken?: string;
  }
}
