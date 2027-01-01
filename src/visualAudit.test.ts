// Auditoria visual (ponto 14 dos ajustes de 31/12): cada defeito visto na varredura vira uma regra que não pode sumir.
import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const css = readdirSync("src").filter((f) => f.endsWith(".css")).map((f) => readFileSync(`src/${f}`, "utf8")).join("\n").replace(/\/\*[\s\S]*?\*\//g, "");
const v3 = readFileSync("src/interface-v3.css", "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
/** Corpo de todas as regras da última camada com exatamente este seletor. */
const rule = (sel: string) => [...v3.matchAll(/([^{}]+)\{([^{}]*)\}/g)].filter((m) => m[1].trim() === sel).map((m) => m[2]).join(";");

describe("auditoria visual: tabelas", () => {
  it("a coluna da caixa do No Shows tem só a largura da caixa", () => {
    expect(rule(".check-cell")).toMatch(/width:44px/);
  });
  it("o destaque da linha só existe com mouse: no toque ele ficava preso em retalhos", () => {
    expect(css).toMatch(/@media \(hover:hover\) \{ \.table tbody tr:hover td \{/);
    expect(css.match(/\.table tbody tr:hover td/g)).toHaveLength(1);
  });
  it("valores do Audit quebram a linha em vez de alargar a página", () => {
    expect(rule(".audit-table .diff li")).toMatch(/overflow-wrap:anywhere/);
  });
  it("o código de lote não é partido ao meio", () => {
    expect(rule(".deliveries-table td:nth-child(3)")).toMatch(/white-space:nowrap/);
  });
  it("as ações do turno a confirmar formam um bloco, não uma escada", () => {
    expect(rule(".review-table .actions")).toMatch(/display:grid/);
  });
  it("no celular o valor fica na coluna do valor, mesmo quando quebra", () => {
    expect(rule(".table:not(.hours-table):not(.linen-table):not(.order-table) > tbody > tr > td[data-label]")).toMatch(/display:grid;grid-template-columns:116px minmax\(0,1fr\)/);
    expect(rule(".table:not(.hours-table):not(.linen-table):not(.order-table) > tbody > tr > td[data-label] > *")).toMatch(/grid-column:2/);
  });
  it("o perfil em People não desce em três linhas; a leitura da geladeira cabe numa", () => {
    expect(rule(".people-table td:nth-child(2)")).toMatch(/min-width:128px/);
    expect(rule(".fridge-table td:first-child")).toMatch(/white-space:nowrap/);
  });
});

describe("auditoria visual: formulários", () => {
  const ROW = ":root[data-theme] #root :is(.filter-row,.filter-panel,.res-toolbar,.toolbar,.hours-bar,.inline-field,.time-list) :is(.filter-search,select,button:not(.tab):not(.chip):not(.chip-x):not(.date-open):not(.link-button),.date-input > input[data-typed],.time-input > input,input[type=search],input[type=text])";
  it("busca, lista, data e botão da mesma linha têm a mesma altura: 40 no computador, 44 no toque", () => {
    expect(rule(ROW)).toMatch(/min-height:40px/);
    expect(rule(ROW)).toMatch(/min-height:44px/);
    expect(rule(".filter-panel,.system-fields")).toMatch(/align-items:end/);
  });
  it("grupo de dias da semana sem moldura preta", () => {
    expect(rule("fieldset.chip-row")).toMatch(/border:0/);
  });
  it("campo com botão ao lado alinha pela base do campo", () => {
    expect(rule(".inline-field:has(> label)")).toMatch(/align-items:flex-end/);
    expect(rule(".profile-list + .inline-field")).toMatch(/margin-top:16px/);
  });
  it("no celular as ações da etiqueta ficam numa linha só", () => {
    expect(rule(".tag-admin-list li > .inline")).toMatch(/flex-wrap:nowrap/);
  });
});

describe("auditoria visual: caixas de diálogo", () => {
  it("campo solto na caixa (label.form) segue o mesmo desenho dos outros campos", () => {
    expect(rule("label.form")).toMatch(/flex-direction:row;flex-wrap:wrap/);
    expect(rule("label.form > :not(small)")).toMatch(/flex:1 1 100%/);
    expect(rule(".dialog-body > label.form + label.form")).toMatch(/margin-top:16px/);
  });
  it("texto de botão não quebra em duas linhas no rodapé", () => {
    expect(rule(".dialog-footer button")).toMatch(/white-space:nowrap/);
  });
  it("prévia da etiqueta fica do tamanho da etiqueta", () => {
    expect(rule(".form > .tag")).toMatch(/align-self:flex-start/);
  });
});
