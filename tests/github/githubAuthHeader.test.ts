import { describe, it, expect } from "vitest";
import { buildGitHubAuthHeader } from "@/lib/githubTreeAuth";

describe("buildGitHubAuthHeader", () => {
  it("uses a user token first, then app credentials, then nothing", () => {
    expect(buildGitHubAuthHeader("ghu_user_token", "id", "sec")).toBe("Bearer ghu_user_token");
    expect(buildGitHubAuthHeader(undefined, "id", "sec")).toBe(
      `Basic ${Buffer.from("id:sec").toString("base64")}`
    );
    expect(buildGitHubAuthHeader(undefined, "", "")).toBeUndefined();
  });
});
