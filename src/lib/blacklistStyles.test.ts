// Cores do Handover: cancelamento de cama em laranja (warn) e Blacklist em vermelho (danger).
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const css = readFileSync(new URL("../styles.css", import.meta.url), "utf8");
describe("destaques do report de cama", () => {
  it("bed_cancel usa o laranja e bed_blacklist o vermelho", () => {
    expect(css).toMatch(/\.timeline-item\.kind-bed_cancel\s*\{[^}]*var\(--warn\)/);
    expect(css).toMatch(/\.timeline-item\.kind-bed_blacklist\s*\{[^}]*var\(--danger\)/);
  });
});
