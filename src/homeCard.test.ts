import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
const css = readFileSync("src/macos.css", "utf8");
describe("cartão do dia na Home", () => {
  it("tem respiro em cima e botão legível nos dois temas", () => {
    expect(css).toMatch(/\.today-top \.today-head \{[^}]*padding-block:1\.25rem!important/);
    expect(css).toMatch(/\.today-top \.today-head button\.primary \{[^}]*color:#1d1d1f!important/);
  });
});
