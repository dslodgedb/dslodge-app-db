// Interface v3: a última camada de estilo. Lê o CSS na ordem em que o navegador recebe.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const imports = [...readFileSync("src/main.tsx", "utf8").matchAll(/^import "(\.\/[^"]+\.css)";/gm)].map((m) => m[1]);
const all = imports.map((f) => readFileSync(`src/${f.slice(2)}`, "utf8")).join("\n").replace(/\/\*[\s\S]*?\*\//g, "");
const rules = [...all.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((m) => ({ sel: m[1].split(",").map((s) => s.trim()), body: m[2] }));
const rule = (sel: string) => rules.filter((r) => r.sel.includes(sel)).map((r) => r.body).join(";");

describe("interface v3", () => {
  it("only one stylesheet comes after macos.css", () => {
    expect(imports.slice(-2)).toEqual(["./macos.css", "./interface-v3.css"]);
  });
  it("the check-in footer takes its own space instead of floating over residents", () => {
    expect(rule(".sheet-footer")).toMatch(/min-height:\s*72px/);
    expect(rule(".sheet-footer")).not.toMatch(/position:\s*(sticky|fixed)/);
    expect(rule(".sheet-frame")).toMatch(/grid-template-rows:\s*minmax\(0,\s*1fr\) auto/);
    expect(all).not.toContain(".sticky-actions");
    // .table recorta com overflow:hidden, e isso soltava o cabeçalho fixo da folha.
    expect(rule(":root[data-theme] .sheet-frame .sheet-table")).toMatch(/overflow:\s*visible/);
    // O quadro recorta: o foco do teclado na lista precisa caber dentro dele.
    expect(rule(":root[data-theme] .sheet-frame .sheet-table-wrap:focus-visible")).toMatch(/outline-offset:\s*-3px !important/);
  });
});
