import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// Pedido do Manager (31/12): toda caixa que abre uma lista mostra uma seta.
const css = readFileSync("src/interface-v3.css", "utf8");
const read = (f: string) => readFileSync(f, "utf8");

describe("seta das caixas com lista", () => {
  it("todo <select> tem a seta nos dois temas, e nenhum fundo de campo a apaga", () => {
    const rule = css.match(/:root\[data-theme\] select:not\(\[multiple\]\) \{([^}]*)\}/)?.[1] ?? "";
    expect(rule).toMatch(/background-image:var\(--select-arrow\)!important/);
    expect(rule).toMatch(/background-repeat:no-repeat!important/);
    expect(rule).toMatch(/padding-right:[^;]+!important/);
    expect(css.match(/--select-arrow:url\(/g)).toHaveLength(2); // claro e escuro
  });
  it("os botões que abrem lista também têm a seta", () => {
    for (const f of ["src/components/ScopeSelect.tsx", "src/components/StaffPicker.tsx", "src/components/UserMenu.tsx"]) expect(read(f), f).toMatch(/<ChevronDown/);
  });
});
