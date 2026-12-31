// Revisão 9: fontes do iPhone (San Francisco) nos aparelhos Apple e Inter nos demais.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const css = ["styles", "theme", "elevate", "redesign", "macos", "interface-v3"].map((f) => readFileSync(`src/${f}.css`, "utf8")).join("\n").replace(/\/\*[\s\S]*?\*\//g, "");
// a última declaração vence; a do papel (Arial) fica de fora
const ui = [...css.replace(/@media print[^{]*\{\s*:root\s*\{[^}]*\}\s*\}/g, "").matchAll(/--font-ui\s*:\s*([^;}]+)/g)].at(-1)?.[1] ?? "";

describe("fontes do sistema", () => {
  it("pede a San Francisco do iPhone/Mac primeiro (-apple-system, SF Pro) e cai na Geist", () => {
    const list = ui.split(",").map((s) => s.trim().replace(/["']/g, ""));
    expect(list[0]).toBe("-apple-system");
    expect(list).toContain("BlinkMacSystemFont");
    expect(list).toContain("SF Pro Text");
    expect(list.indexOf("Geist Variable")).toBeGreaterThan(list.indexOf("SF Pro Text"));
    expect(list.at(-1)).toBe("sans-serif");
  });
  it("não carrega mais a Plus Jakarta Sans", () => {
    expect(css).not.toMatch(/jakarta/i);
  });
  it("números e relógio usam a mesma família, com algarismos tabulares", () => {
    expect(css).toMatch(/font-variant-numeric:\s*tabular-nums/);
  });
});
