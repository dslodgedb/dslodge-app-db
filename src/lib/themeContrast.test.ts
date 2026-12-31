// Revisão 8: paleta por casa no claro e no escuro. Todo par texto/fundo cumpre WCAG AA (4,5:1) e as casas
// nunca voltam a ficar parecidas no modo claro.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const css = ["styles", "theme", "elevate", "redesign", "macos", "interface-v3"].map((f) => readFileSync(`src/${f}.css`, "utf8")).join("\n").replace(/\/\*[\s\S]*?\*\//g, "");

function block(theme: string, house: string): Record<string, string> {
  // a cascata inteira: mais força vence; com a mesma força, a última camada
  const force: Record<string, number> = { ":root": 0, [`:root[data-theme="${theme}"]`]: 1, [`:root[data-theme="${theme}"][data-house]`]: 2, [`:root[data-theme="${theme}"][data-house="${house}"]`]: 2 };
  const out: Record<string, string> = {}, won: Record<string, number> = {};
  for (const m of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) for (const sel of m[1].split(",").map((s) => s.trim())) {
    if (!(sel in force)) continue;
    for (const d of m[2].matchAll(/(--[\w-]+)\s*:\s*([^;]+);?/g)) if (force[sel] >= (won[d[1]] ?? 0)) { out[d[1]] = d[2].trim(); won[d[1]] = force[sel]; }
  }
  return out;
}
function lum(hex: string) {
  const h = hex.replace("#", "");
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
const ratio = (a: string, b: string) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
const stops = (v: string) => [...v.matchAll(/#[0-9a-fA-F]{6}/g)].map((m) => m[0]);

const CASES = [["light", "amiens"], ["light", "connolly"], ["dark", "amiens"], ["dark", "connolly"]] as const;

describe.each(CASES)("paleta %s / %s", (theme, house) => {
  const t = block(theme, house);
  it("define todos os tokens", () => {
    for (const k of ["--bg", "--surface", "--surface-2", "--ink", "--ink-2", "--ink-3", "--hc", "--hc2", "--on-hc", "--hero", "--on-hero", "--hero-btn-ink"]) expect(t[k], k).toBeTruthy();
  });
  it("texto legível sobre os fundos (AA)", () => {
    for (const ink of ["--ink", "--ink-2", "--ink-3", "--hc"]) for (const bg of ["--bg", "--surface", "--surface-2"]) {
      expect(ratio(t[ink], t[bg]), `${ink} on ${bg}`).toBeGreaterThanOrEqual(4.5);
    }
  });
  it("texto sobre a cor da casa e sobre o gradiente (AA)", () => {
    expect(ratio(t["--on-hc"], t["--hc"])).toBeGreaterThanOrEqual(4.5);
    for (const s of stops(t["--hero"])) expect(ratio(t["--on-hero"], s), `hero ${s}`).toBeGreaterThanOrEqual(4.5);
  });
  it("botão branco do topo (No Shows) é legível", () => {
    expect(ratio(t["--hero-btn-ink"], "#ffffff")).toBeGreaterThanOrEqual(4.5);
  });
});

describe("as casas se distinguem", () => {
  for (const theme of ["light", "dark"]) {
    it(`no modo ${theme} a cor da casa tem matiz diferente (fundos neutros iguais, cores aprovadas)`, () => {
      const rgb = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
      const [ar, , ab] = rgb(block(theme, "amiens")["--hc"]); const [cr, , cb] = rgb(block(theme, "connolly")["--hc"]);
      expect(ar - ab).toBeGreaterThan(60); // âmbar: mais vermelho que azul
      expect(cb - cr).toBeGreaterThan(60); // azul: mais azul que vermelho
    });
  }
});
