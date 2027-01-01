import { readFileSync } from "node:fs";
import { expect, it } from "vitest";

const css = (f: string) => readFileSync(`src/${f}.css`, "utf8").replace(/\/\*[\s\S]*?\*\//g, "");

// O tema pinta todo botão comum de cinza; sem uma regra mais forte, "Received" marcado ficava com letra branca sobre cinza.
it("Dinner: o Received marcado vence o cinza comum dos botões, nos dois temas", () => {
  const rule = css("interface-v3").match(/:root\[data-theme\] button\.took-btn\.is-on:not\(\.primary\)\s*\{([^}]*)\}/)?.[1] ?? "";
  expect(rule).toMatch(/background:\s*var\(--ok\)/);
  expect(rule).toMatch(/color:\s*var\(--surface\)/);
});
