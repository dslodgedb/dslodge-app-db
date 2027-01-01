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
    expect(rule(".table:not(.hours-table):not(.linen-table):not(:where(.order-table)) > tbody > tr > td[data-label]")).toMatch(/display:grid;grid-template-columns:116px minmax\(0,1fr\)/);
    expect(rule(".table:not(.hours-table):not(.linen-table):not(:where(.order-table)) > tbody > tr > td[data-label] > *")).toMatch(/grid-column:2/);
  });
  it("o perfil em People não desce em três linhas; a leitura da geladeira cabe numa", () => {
    expect(rule(".people-table td:nth-child(2)")).toMatch(/min-width:104px/);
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

describe("auditoria visual: cartões", () => {
  it("cor da situação do pedido vem do tema, não de um hex fixo para claro e escuro", () => {
    for (const st of ["created", "placed", "awaiting", "delivered", "cancelled"])
      expect(css).toMatch(new RegExp(`\\.order-pool-item \\.tag\\.status-${st} \\{ color:var\\(--`));
  });
  it("vermelho dos feriados bloqueados dá leitura ao texto branco", () => {
    const hex = css.match(/--hol-locked:\s*#([0-9a-f]{6})/i)![1];
    const [r, g, b] = [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
    expect(1.05 / (0.2126 * r + 0.7152 * g + 0.0722 * b + 0.05)).toBeGreaterThanOrEqual(4.5);
  });
  it("título do Check-In quebra com espaço entre as linhas", () => {
    expect(rule(".display-sm")).toMatch(/line-height:1\.2/);
  });
  it("totais da semana e detalhe do preço com respiro entre título, tabela e botão", () => {
    expect(rule(".linen-totals,.price-detail")).toMatch(/display:grid;gap:16px/);
  });
  it("semana inteira da escala cabe em 1280", () => {
    expect(v3).toMatch(/repeat\(7,minmax\(128px,1fr\)\)/);
    expect(rule(":root[data-theme] .rota-week .rota-shift .rota-who")).toMatch(/white-space:normal/); // o nome desce, não é cortado
  });
});

describe("auditoria visual: navegação e toque", () => {
  it("botões da barra de baixo não parecem marcados", () => {
    expect(v3).toMatch(/:root\[data-theme\] #root \.bottom-nav button \{ background:transparent!important/);
  });
  it("o × da etiqueta de hora não vira uma caixa branca", () => {
    expect(css).toMatch(/:root\[data-theme\] #root \.chip-x \{[^}]*background:transparent!important/);
  });
  it("menu lateral rola sem mostrar uma segunda barra", () => {
    expect(rule(".sidebar")).toMatch(/scrollbar-width:none/);
    expect(rule(".sidebar::-webkit-scrollbar")).toMatch(/display:none/);
  });
  it("no toque, todo botão comum tem 44 px", () => {
    expect(v3).toMatch(/@media \(pointer:coarse\) \{ :root\[data-theme\] #root :is\(button:not\(\[class\]\)[^{]*\{ min-height:44px/);
  });
});
describe("auditoria visual: caixa larga no celular", () => {
  it("encosta na base da tela, como folha, em vez de flutuar no topo", () => {
    expect(v3).toMatch(/@media \(max-width:719px\) \{ :root\[data-theme\] \.dialog-wide \{ inset:auto 0 0;margin:0/);
  });
});

describe("auditoria visual: contadores", () => {
  it("o número fica no centro da bolha: altura de linha igual à altura da bolha", () => {
    expect(v3).toContain(":is(.bell-dot,.nav-badge) { line-height:18px }");
    expect(v3).toContain(".bottom-icon .nav-badge { line-height:16px }");
  });
});

describe("auditoria visual: aviso de Blacklist", () => {
  it("o botão Open report fica em uma linha e desce inteiro quando não cabe ao lado do nome", () => {
    expect(v3).toContain(".due-list li:has(.button-link) { flex-wrap:wrap;align-items:center }");
    expect(v3).toContain(".due-list .button-link { flex:none;white-space:nowrap }");
  });
  it("o botão de fechar não encolhe ao lado de um título longo", () => {
    expect(v3).toContain(".dialog-header .icon-button { flex:none }");
  });
});

describe("auditoria visual: cartões do Check-In List", () => {
  it("dividem a largura por igual e, com muitos horários no celular, rolam em vez de espremer", () => {
    expect(v3).toContain(".step-cards { display:grid;grid-auto-flow:column;grid-auto-columns:minmax(104px,1fr);");
  });
  it("o escolhido tem o contorno na cor da casa", () => {
    expect(v3).toMatch(/:root\[data-theme\] #root \.step-cards \.step\[aria-selected="true"\] \{ border-color:var\(--hc\)/);
  });
});
