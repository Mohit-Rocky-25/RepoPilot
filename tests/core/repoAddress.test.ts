import { describe, expect, it } from "vitest";
import { looksLikeQuestion, pageForAddress } from "@/lib/repoAddress";

describe("pageForAddress", () => {
  it("opens the same thing GitHub shows at that address", () => {
    expect(pageForAddress("pallets", "flask", [])).toBe("/explore?owner=pallets&repo=flask");
    expect(pageForAddress("pallets", "flask", ["blob", "main", "src", "flask", "app.py"])).toBe("/explore?owner=pallets&repo=flask&sha=main&file=src%2Fflask%2Fapp.py");
    expect(pageForAddress("pallets", "flask", ["tree", "3.0.x", "src"])).toBe("/explore?owner=pallets&repo=flask&sha=3.0.x&dir=src");
    expect(pageForAddress("pallets", "flask", ["issues", "12"])).toBe("/issues?issue=pallets%2Fflask%2312");
    expect(pageForAddress("pallets", "flask", ["pull", "12", "files"])).toBe("/pulls?pull=pallets%2Fflask%2312");
  });

  it("goes to the repository for pages it has no match for", () => {
    expect(pageForAddress("pallets", "flask", ["actions"])).toBe("/explore?owner=pallets&repo=flask");
  });

  it("leaves addresses that cannot be a repository alone", () => {
    expect(pageForAddress("settings", "nothing", [])).toBeNull();
    expect(pageForAddress("pallets", "..", [])).toBeNull();
    expect(pageForAddress("a b", "flask", [])).toBeNull();
  });
});

describe("looksLikeQuestion", () => {
  it("tells a question from a search", () => {
    for (const q of ["How does routing work?", "where is url_for defined", "explain the request context", "applyDiscount returns null, why?"]) {
      expect(looksLikeQuestion(q)).toBe(true);
    }
    for (const q of ["url_for", "how", "class Flask", "TODO fix", "what_is", "a ? b : c"]) expect(looksLikeQuestion(q)).toBe(false);
  });
});
