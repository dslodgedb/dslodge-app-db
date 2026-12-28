// Marca escolhida, texto do botão Seen e nomes em Manage recurring precisam ficar legíveis nos dois temas.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const css = readFileSync("src/macos.css", "utf8");
const lum = (hex: string) => {
  const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((x) => (x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4));
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
};
const onWhite = (hex: string) => 1.05 / (lum(hex) + 0.05);

describe("marcas visíveis", () => {
  for (const res of ["seen", "not_seen", "absent"]) {
    it(`Check-In List: ${res} escolhido tem cor própria e contraste AA`, () => {
      const rule = css.match(new RegExp(`:root\\[data-theme\\] \\.result-buttons button\\.small\\.selected\\.result-${res} \\{([^}]*)\\}`))?.[1];
      expect(rule, "regra do botão escolhido").toBeTruthy();
      const bg = rule!.match(/background:(#[0-9a-f]{6})!important/)?.[1];
      expect(bg).toBeTruthy();
      expect(onWhite(bg!)).toBeGreaterThanOrEqual(4.5);
      expect(rule).toContain("color:#fff!important");
    });
  }

  it("botão Seen usa a cor de texto do tema", () => {
    expect(css).toMatch(/:root\[data-theme\] \.seen-btn:not\(:disabled\) \{[^}]*color:var\(--ink\)/);
  });

  it("Manage recurring não reserva a coluna da caixa de marcar", () => {
    expect(css).toMatch(/:root\[data-theme\] \.task-item\.no-check \{[^}]*grid-template-columns:minmax\(0,1fr\) auto/);
  });

  it("celular estreito: barra do topo e Home cabem na largura da tela", () => {
    expect(css).toMatch(/@media \(max-width:399px\) \{[^@]*\.topbar \{[^}]*padding-inline:\.75rem/);
    expect(css).toMatch(/@media \(max-width:719px\) \{\s*:root\[data-theme\] :is\(\.bento,\.alert-columns,\.pending-list\) \{ grid-template-columns:minmax\(0,1fr\) \}/);
    expect(css).toMatch(/\.dash-charts \{ grid-template-columns:repeat\(auto-fit,minmax\(min\(100%,22rem\),1fr\)\) \}/);
    expect(css).toMatch(/\.pending-list \.pending-label \{[^}]*white-space:normal/);
  });
});
