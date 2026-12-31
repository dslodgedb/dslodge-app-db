// Interface v3: a última camada de estilo. Lê o CSS na ordem em que o navegador recebe.
import { readdirSync, readFileSync } from "node:fs";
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

  it("in the Check-In List the header sticks to its own frame, not over the first resident", () => {
    expect(all).toMatch(/:is\([^)]*\.sheet-table-wrap[^)]*\) \.table thead th \{\s*top:\s*0/);
  });

  const final = (theme: string, house: string) => {
    const sels = [":root", `:root[data-theme="${theme}"]`, `:root[data-theme="${theme}"][data-house]`, `:root[data-theme="${theme}"][data-house="${house}"]`];
    const out: Record<string, [number, string]> = {};
    for (const r of rules) for (const s of r.sel) {
      const w = sels.indexOf(s);
      if (w >= 0) for (const d of r.body.matchAll(/(--[\w-]+)\s*:\s*([^;]+)/g)) if (!out[d[1]] || Math.min(w, 2) >= Math.min(out[d[1]][0], 2)) out[d[1]] = [w, d[2].trim()];
    }
    return Object.fromEntries(Object.entries(out).map(([k, v]) => [k, v[1]]));
  };
  const lum = (hex: string) => {
    expect(hex).toMatch(/^#([0-9a-f]{3}){1,2}$/i);
    const h = hex.length === 4 ? [...hex.slice(1)].map((c) => c + c).join("") : hex.slice(1);
    const [r, g, b] = [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const ratio = (a: string, b: string) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
  const APPROVED = {
    light: { "--bg": "#f5f7fb", "--paper": "#f5f7fb", "--surface": "#ffffff", "--surface-2": "#eceff5", "--chrome": "#f6f8fc", "--ink": "#182230", "--line": "#e4e7ec", "--line-strong": "#d0d5dd" },
    dark: { "--bg": "#0b121e", "--paper": "#0b121e", "--surface": "#151f29", "--surface-2": "#22303e", "--chrome": "#111823", "--ink": "#f1f5f9", "--line": "#263342", "--line-strong": "#344155" },
  } as const;
  describe.each([["light", "amiens"], ["light", "connolly"], ["dark", "amiens"], ["dark", "connolly"]] as const)("approved colours, %s %s", (theme, house) => {
    const t = final(theme, house);
    it("uses the colours of the approved previews", () => expect(t).toMatchObject(APPROVED[theme]));
    it("text reads on every background (4.5:1)", () => {
      for (const ink of ["--ink", "--ink-2", "--ink-3", "--hc"]) for (const bg of ["--bg", "--surface", "--surface-2"]) expect(ratio(t[ink], t[bg]), `${ink} on ${bg}`).toBeGreaterThanOrEqual(4.5);
      for (const k of ["person", "place", "report"]) expect(ratio(t[`--m-${k}-ink`], t[`--m-${k}-bg`]), k).toBeGreaterThanOrEqual(4.5);
      expect(ratio(t["--on-hc"], t["--hc"])).toBeGreaterThanOrEqual(4.5);
    });
    it("field outlines are visible (3:1)", () => { for (const bg of ["--bg", "--surface"]) expect(ratio(t["--line-control"], t[bg]), bg).toBeGreaterThanOrEqual(3); });
  });
  it("the old greys are gone", () => {
    for (const f of readdirSync("src").filter((x) => x.endsWith(".css"))) expect(readFileSync(`src/${f}`, "utf8"), f).not.toMatch(/#(1c1c1e|2a2a2c|3a3a3c)/i);
  });
  it("the browser bar follows the page background", () => {
    const src = readFileSync("src/lib/theme.ts", "utf8");
    expect(src).toContain("#0b121e"); expect(src).toContain("#f5f7fb");
  });
  describe("print and legal pages", () => {
    const print = [...all.matchAll(/@media print\s*\{((?:[^{}]*\{[^{}]*\})*)\s*\}/g)].map((m) => m[1]).join("\n");
    it("the table header repeats on each page and no row is cut in two", () => {
      expect(print).toMatch(/thead[^{}]*\{[^}]*display:\s*table-header-group/);
      expect(print).toMatch(/tr[^{}]*\{[^}]*break-inside:\s*avoid/);
    });
    it("prints black on white, without the controls, in both themes", () => {
      expect(print).toMatch(/:root:not\(#p\) :is\(body,body \*\)[^{}]*\{[^}]*color:#000!important[^}]*background:transparent!important/);
      expect(print).toMatch(/\.toolbar button[^{}]*\{[^}]*display:\s*none/);
    });
    it("a house longer than a page starts right under the title", () => {
      expect(print).toMatch(/\.continuity-house\s*\{[^}]*break-inside:\s*auto/);
      expect(print).not.toMatch(/\.continuity-house\s*\{[^}]*break-inside:\s*avoid/);
    });
    it("the paper keeps its own measures: title 16 pt, body 11 pt, 4 mm above the table", () => {
      expect(rule(".print-sheet")).toMatch(/font-size:\s*11pt/);
      expect(rule(".print-header h1")).toMatch(/font-size:\s*16pt/);
      expect(rule(":root[data-theme] .print-table")).toMatch(/margin-top:\s*4mm/);
    });
    it("legal pages keep a readable line", () => expect(rule(".legal-page")).toMatch(/max-width:\s*72ch/));
  });
  describe("tablet, 720 to 1099 px", () => {
    it("table cells never break a word, a date or a button in two", () => {
      expect(all).not.toMatch(/\.table td, \.table th \{[^}]*overflow-wrap:\s*anywhere/);
      expect(all).toMatch(/\.table :is\(td,th\) button \{[^}]*white-space:\s*nowrap/);
    });
    it.each(["Absences", "Warnings", "Deliveries", "Users"])("%s: a table wider than the screen scrolls in its own frame, never the page", (page) => {
      expect(readFileSync(`src/pages/${page}.tsx`, "utf8")).toMatch(/<div className="table-scroll"><table className="table/);
    });
    it("the small main button keeps the house colour in the dark theme", () => {
      expect(all).not.toMatch(/:root\[data-theme="dark"\] :is\([^{]*button\.small[,)][^{]*\{[^}]*background-color/);
    });
    it("a checkbox is a square in every label", () => {
      expect(rule(':root[data-theme] input[type="checkbox"]:not([role="switch"])')).toMatch(/width:\s*18px;min-width:\s*18px;height:\s*18px;padding:\s*0/);
    });
    it("the six welfare checks share the line, none alone below", () => {
      expect(rule(".rounds-strip .rounds-list")).toMatch(/repeat\(6,/);
    });
  });
  it("no more !important than today, and no rules for the old date fields", () => {
    expect(all.match(/!important/g)!.length).toBeLessThanOrEqual(636);
    expect(all).not.toMatch(/input\[type="(date|time|datetime-local)"\]/);
  });
});
