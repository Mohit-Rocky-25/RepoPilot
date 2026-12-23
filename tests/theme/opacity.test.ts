import postcss from "postcss";
import tailwindcss from "tailwindcss";
import { describe, expect, it } from "vitest";
import config from "../../tailwind.config";

const css = async (classes: string) =>
  (await postcss([tailwindcss({ ...config, content: [{ raw: classes }], corePlugins: { preflight: false } })]).process("@tailwind utilities", { from: undefined })).css;

describe("theme colours", () => {
  it("can be made lighter with a class such as bg-theme-blue/10", async () => {
    const out = await css("bg-theme-blue/10 border-theme-red/30 text-theme-code-text/90");
    expect(out).toContain("background-color: color-mix(in srgb, var(--color-blue) 10%, transparent)");
    expect(out).toContain("border-color: color-mix(in srgb, var(--color-red) 30%, transparent)");
    expect(out).toContain("color: color-mix(in srgb, var(--code-text) 90%, transparent)");
  });

  it("stay plain variables without one", async () => {
    expect(await css("bg-theme-blue")).toContain("background-color: var(--color-blue)");
  });
});
