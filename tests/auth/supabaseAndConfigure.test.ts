import { describe, it, expect } from "vitest";
import { GET, POST } from "../../src/app/api/auth/[...nextauth]/route";
import { sanitizeReturnUrl } from "../../src/lib/googleAuth";

describe("Auth.js v5 Stateless JWT & Security Configuration", () => {
  it("exports GET and POST Auth.js route handlers", () => {
    expect(typeof GET).toBe("function");
    expect(typeof POST).toBe("function");
  });

  it("sanitizes returnUrl to prevent open-redirect vulnerabilities", () => {
    expect(sanitizeReturnUrl("/explore?file=src/app.ts")).toBe("/explore?file=src/app.ts");
    expect(sanitizeReturnUrl("https://evil.com/phish")).toBe("/");
    expect(sanitizeReturnUrl("//evil.com/phish")).toBe("/");
    expect(sanitizeReturnUrl("/\\evil.com/phish")).toBe("/");
    expect(sanitizeReturnUrl(undefined, "/login")).toBe("/login");
  });
});
