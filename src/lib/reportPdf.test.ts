// PDF do relatório: arquivo pronto, com cabeçalho e rodapé em todas as páginas e os mesmos números da tela.
import { describe, expect, it } from "vitest";
import { translate } from "@/i18n";
import { pdfFileName, renderReportPdf, type PdfMeta } from "./reportPdf";
import type { Section } from "./reportModel";

const t = ((k: string, v?: Record<string, string | number>) => translate("en-IE", k, v)) as PdfMeta["t"];
const meta: PdfMeta = { houses: "Both houses", from: "2026-12-01", to: "2026-12-31", generatedAt: new Date("2026-12-31T20:05:00Z"), generatedBy: "Seán Murphy", t, locale: "en-IE" };
const x = Array.from({ length: 31 }, (_, i) => ({ short: `${i + 1}/12`, full: `${i + 1}/12/2026` }));
const kpi = (label: string, value: string, delta = "+3 vs previous") => ({ key: label, label, value, note: null, split: "Amiens\u00a02 · Connolly\u00a01", metrics: [], delta: { text: delta, tone: "bad" as const } });
const overview: Section = { key: "overview", title: "Overview", notes: ["Previous: 01/11/2026 to 30/11/2026."],
  kpis: [kpi("Average occupied", "33.3"), kpi("Admissions", "12"), kpi("Cancelled beds", "4"), kpi("No Shows", "5"), kpi("Warnings", "7"), kpi("Maintenance opened", "9")],
  charts: [
    { key: "occupancy", title: "Occupied beds per day", kind: "line", empty: false, x, series: [{ name: "Amiens St.", tone: "amiens", values: x.map(() => 20) }, { name: "Connolly", tone: "connolly", values: x.map(() => 13) }] },
    { key: "movement", title: "Movement", kind: "columns", empty: true, x, series: [] },
  ], tables: [] };
const big: Section = { key: "occupancy", title: "Occupancy", kpis: [], charts: [overview.charts[0]],
  tables: [{ key: "t", title: "Bed occupancy", columns: ["Total", "Amiens", "Connolly"], rows: Array.from({ length: 70 }, (_, i) => ({ label: `Row ${i}`, metric: null, cells: ["1", "2", "3"] })) }] };
const text = (b: Uint8Array) => new TextDecoder("windows-1252").decode(b);
/** Texto de cada página, na ordem. */
const pages = (b: Uint8Array) => text(b).split("stream\n").filter((_, i) => i % 2 === 1).map((s) => s.split("\nendstream")[0]).filter((s) => s.includes(" Tj"))
  .map((s) => [...s.matchAll(/\(((?:\\.|[^\\)])*)\) Tj/g)].map((m) => m[1].replace(/\\(.)/g, "$1")));

describe("arquivo", () => {
  const pdf = renderReportPdf([overview, big], meta);
  it("é um PDF com a tabela de objetos no lugar certo", () => {
    const s = text(pdf);
    expect(s.startsWith("%PDF-1.4")).toBe(true);
    expect(s.trimEnd().endsWith("%%EOF")).toBe(true);
    const at = Number(/startxref\n(\d+)/.exec(s)![1]);
    expect(s.slice(at, at + 4)).toBe("xref");
    [...s.slice(at).matchAll(/^(\d{10}) 00000 n/gm)].forEach((m, i) => expect(s.slice(Number(m[1])).startsWith(`${i + 1} 0 obj`)).toBe(true));
  });
  it("todas as páginas têm o nome da casa, o período, quem gerou e a numeração; nunca o endereço do site", () => {
    const all = pages(pdf);
    expect(all.length).toBeGreaterThan(1);
    all.forEach((p, i) => {
      expect(p).toContain("47/48 Amiens & Connolly Lodge");
      expect(p).toContain("Both houses · 01/12/2026 to 31/12/2026");
      expect(p).toContain(`Page ${i + 1} of ${all.length}`);
      expect(p).toContain("Confidential");
      expect(p.some((l) => l.includes("by Seán Murphy"))).toBe(true);
      expect(p.length).toBeGreaterThan(8); // nenhuma página só com cabeçalho e rodapé
    });
    expect(text(pdf)).not.toMatch(/https?:|vercel|www\./i);
  });
  it("números, comparação, tabelas e aviso de período vazio são os do modelo", () => {
    const all = pages(pdf).flat();
    for (const k of overview.kpis) { expect(all).toContain(k.label); expect(all).toContain(k.value); }
    expect(all).toContain("+3 vs previous");
    expect(all).toContain("Previous: 01/11/2026 to 30/11/2026.");
    expect(all).toContain("No records in this period");
    for (let i = 0; i < 70; i++) expect(all.filter((l) => l === `Row ${i}`)).toHaveLength(1);
  });
  it("gráfico já mostrado não se repete; a tabela que continua noutra página repete as colunas", () => {
    const all = pages(pdf);
    expect(all.flat().filter((l) => l === "Occupied beds per day")).toHaveLength(1);
    expect(all.filter((p) => p.includes("Row 0") || p.includes("Row 69")).every((p) => p.includes("Connolly"))).toBe(true);
  });
  it("tabela curta não se divide entre páginas", () => {
    const short = (key: string): Section["tables"][number] => ({ key, title: `Table ${key}`, columns: ["Total"], rows: Array.from({ length: 7 }, (_, i) => ({ label: `${key}-${i}`, metric: null, cells: ["1"] })) });
    const all = pages(renderReportPdf([{ ...big, charts: [], tables: ["a", "b", "c", "d", "e", "f", "g"].map(short) }], meta));
    expect(all.length).toBe(2);
    for (const k of ["a", "b", "c", "d", "e", "f", "g"]) expect(all.filter((p) => p.some((l) => l.startsWith(`${k}-`)))).toHaveLength(1);
  });
  it("nada é escrito fora da folha", () => {
    for (const m of text(pdf).matchAll(/1 0 0 1 ([\d.-]+) ([\d.-]+) Tm/g)) {
      expect(Number(m[1])).toBeGreaterThanOrEqual(30); expect(Number(m[1])).toBeLessThan(565);
      expect(Number(m[2])).toBeGreaterThan(20); expect(Number(m[2])).toBeLessThan(830);
    }
  });
  it("texto digitado com parênteses, letras polacas ou nome comprido não quebra o arquivo", () => {
    const s: Section = { ...big, tables: [], charts: [{ key: "l", title: "Top locations", kind: "ranks", empty: false, items: [{ label: "Łazienka (górna) \\ Żółć", value: 2, text: "€2.00", tone: "one" }, { label: "W".repeat(200), value: 1, text: "1", tone: "one" }] }] };
    const all = pages(renderReportPdf([s], meta)).flat();
    expect(all).toContain("Lazienka (górna) \\ Zólc");
    expect(all).toContain("€2.00");
    expect(all.some((l) => /^W{10,}…$/.test(l))).toBe(true);
  });
  it("o logo entra na primeira página e nas outras", () => {
    const s = text(renderReportPdf([overview, big], meta, { jpeg: new Uint8Array([255, 216, 255, 217]), width: 560, height: 416 }));
    expect(s).toContain("/Filter /DCTDecode");
    expect(s.match(/\/Logo Do/g)!.length).toBe(pages(pdf).length);
  });
});

it("nome do arquivo com a casa e as datas", () => {
  expect(pdfFileName("Both houses", "2026-12-01", "2026-12-31")).toBe("report-both-houses-2026-12-01-to-2026-12-31.pdf");
  expect(pdfFileName("Amiens St.", "2026-12-31", "2026-12-31")).toBe("report-amiens-st-2026-12-31.pdf");
});
