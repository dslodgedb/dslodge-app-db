import { layoutTimeChart } from "./chartGeometry";
import { fitText, PAGE, PdfWriter, textWidth, type Jpeg } from "./pdfWriter";
import type { Chart, Kpi, RankChart, ReportInput, Section, Table, TimeChart, Tone } from "./reportModel";
import { formatCivilDate, formatDateTime } from "./time";

export type PdfMeta = { houses: string; from: string; to: string; generatedAt: Date; generatedBy: string; t: ReportInput["t"]; locale: string };

const INK = "#1b2430", SOFT = "#51606f", LINE = "#d9dee6";
const TONES: Record<Tone, string> = { amiens: "#c2761d", connolly: "#2563eb", one: "#0d9488", two: "#a855f7" };
const DELTA = { good: "#0f6b3f", bad: "#b3261e", flat: SOFT };
const LEFT = 40, RIGHT = PAGE.w - 40, WIDTH = RIGHT - LEFT, TOP = 96, BOTTOM = PAGE.h - 56, GAP = 18;

/** Nome do arquivo: casa e datas, sem espaço nem acento. */
export function pdfFileName(houses: string, from: string, to: string): string {
  const slug = houses.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  return `report-${slug}-${from === to ? from : `${from}-to-${to}`}.pdf`;
}

/** Desenha o relatório inteiro em A4, com o modelo que a tela usa. */
export function renderReportPdf(sections: Section[], meta: PdfMeta, logo?: Jpeg | null): Uint8Array {
  const { t, locale } = meta;
  const period = t("reports.pdfPeriod", { houses: meta.houses, from: formatCivilDate(meta.from, locale), to: formatCivilDate(meta.to, locale) });
  const pdf = new PdfWriter(`${t("reports.pdfTitle")} - ${period}`, logo);
  const fmt = (n: number) => new Intl.NumberFormat(locale, { maximumFractionDigits: 1 }).format(n);
  let y = TOP;

  const newPage = () => {
    pdf.addPage();
    pdf.drawLogo(LEFT, 30, 48, 36);
    const x = logo ? LEFT + 60 : LEFT;
    pdf.text(t("app.name"), x, 46, { size: 12, bold: true, color: INK });
    pdf.text(period, x, 62, { size: 9, color: SOFT });
    pdf.text(t("reports.pdfTitle"), RIGHT, 46, { size: 14, bold: true, color: INK, align: "right" });
    pdf.line([[LEFT, 76], [RIGHT, 76]], 0.75, LINE);
    y = TOP;
  };
  /** Garante espaço para o bloco; se não couber, ele vai inteiro para a página seguinte. */
  const need = (h: number) => { if (y + h > BOTTOM) newPage(); };
  const heading = (title: string, x: number, at: number, w: number) => pdf.text(fitText(title, 10, w, true), x, at + 9, { size: 10, bold: true, color: INK });

  const kpiRows = (kpis: Kpi[]) => Math.ceil(kpis.length / 3);
  const KPI_H = 66;
  const drawKpis = (kpis: Kpi[]) => {
    const w = WIDTH / 3;
    kpis.forEach((k, i) => {
      const x = LEFT + (i % 3) * w, top = y + Math.floor(i / 3) * KPI_H;
      if (i % 3) pdf.line([[x - 8, top], [x - 8, top + KPI_H - 14]], 0.75, LINE);
      pdf.text(k.label, x, top + 8, { size: 8.5, color: SOFT });
      pdf.text(k.value, x, top + 27, { size: 18, bold: true, color: INK });
      if (k.delta) pdf.text(k.delta.text, x + textWidth(k.value, 18, true) + 8, top + 27, { size: 8.5, color: DELTA[k.delta.tone] });
      [k.note, k.split].filter((s): s is string => !!s).forEach((s, j) => pdf.text(fitText(s, 8, w - 16), x, top + 39 + j * 11, { size: 8, color: SOFT }));
    });
    y += kpiRows(kpis) * KPI_H;
  };

  const chartHeight = (c: Chart) => (c.empty ? 42 : c.kind === "ranks" ? 20 + c.items.length * 22 : 168);
  const drawTime = (c: TimeChart, top: number) => {
    let lx = RIGHT;
    if (c.series.length > 1) for (const s of [...c.series].reverse()) {
      lx -= textWidth(s.name, 8.5);
      pdf.text(s.name, lx, top + 9, { size: 8.5, color: SOFT });
      pdf.rect(lx - 12, top + (c.kind === "line" ? 5 : 2), 8, c.kind === "line" ? 2 : 8, TONES[s.tone]);
      lx -= 26;
    }
    heading(c.title, LEFT, top, lx - LEFT);
    const g = layoutTimeChart(c, { x: LEFT + 26, y: top + 24, w: WIDTH - 26, h: 122 }, 34);
    for (const k of g.ticks) {
      pdf.line([[LEFT + 26, k.y], [RIGHT, k.y]], 0.5, LINE);
      pdf.text(fmt(k.value), LEFT + 20, k.y + 3, { size: 8, color: SOFT, align: "right" });
    }
    for (const i of g.labels) pdf.text(c.x[i].short, g.centers[i], g.bottom + 13, { size: 8, color: SOFT, align: "center" });
    for (const b of g.columns) pdf.rect(b.x, b.y, b.w, b.h, TONES[c.series[b.series].tone]);
    g.lines.forEach((pts, i) => pdf.line(pts, 1.5, TONES[c.series[i].tone]));
  };
  const drawRanks = (c: RankChart, x: number, top: number, w: number) => {
    heading(c.title, x, top, w);
    const max = Math.max(1, ...c.items.map((i) => i.value));
    c.items.forEach((item, i) => {
      const at = top + 20 + i * 22, value = textWidth(item.text, 8.5, true);
      pdf.text(fitText(item.label, 8.5, w - value - 12), x, at + 8, { size: 8.5, color: INK });
      pdf.text(item.text, x + w, at + 8, { size: 8.5, bold: true, color: INK, align: "right" });
      if (item.value > 0) pdf.rect(x, at + 12, (item.value / max) * w, 4, TONES[item.tone]);
    });
  };
  const drawChart = (c: Chart, x: number, top: number, w: number) => {
    if (c.empty) { heading(c.title, x, top, w); pdf.text(t("reports.noRecords"), x, top + 26, { size: 8.5, color: SOFT }); }
    else if (c.kind === "ranks") drawRanks(c, x, top, w);
    else drawTime(c, top);
  };
  /** Gráficos no tempo ocupam a largura toda; os de barras vão dois a dois. */
  const chartRows = (charts: Chart[]) => charts.reduce<Chart[][]>((rows, c) => {
    const last = rows[rows.length - 1];
    if (c.kind === "ranks" && last?.length === 1 && last[0].kind === "ranks") last.push(c); else rows.push([c]);
    return rows;
  }, []);

  const ROW = 17, columnX = (table: Table, i: number) => RIGHT - (table.columns.length - 1 - i) * 78;
  /** Tabela curta fica inteira numa página; a comprida pode continuar na seguinte. */
  const keepTogether = (table: Table) => 16 + ROW * (table.rows.length <= 15 ? table.rows.length : 4);
  const tableHead = (table: Table) => {
    heading(table.title, LEFT, y, WIDTH / 2);
    table.columns.forEach((c, i) => pdf.text(c, columnX(table, i), y + 9, { size: 8.5, color: SOFT, align: "right" }));
    y += 16;
  };
  const drawTable = (table: Table) => {
    tableHead(table);
    for (const r of table.rows) {
      if (y + ROW > BOTTOM) { newPage(); tableHead(table); }
      pdf.line([[LEFT, y], [RIGHT, y]], 0.5, LINE);
      pdf.text(fitText(r.label, 8.5, WIDTH - table.columns.length * 78 - 8), LEFT, y + 12, { size: 8.5, color: INK });
      r.cells.forEach((cell, i) => pdf.text(cell, columnX(table, i), y + 12, { size: 8.5, bold: i === 0, color: INK, align: "right" }));
      y += ROW;
    }
    y += GAP;
  };

  const drawn = new Set<string>();
  newPage();
  for (const section of sections) {
    const rows = chartRows(section.charts.filter((c) => !drawn.has(c.key)));
    section.charts.forEach((c) => drawn.add(c.key));
    const rowHeight = (row: Chart[]) => Math.max(...row.map(chartHeight));
    const first = section.kpis.length ? kpiRows(section.kpis) * KPI_H : rows.length ? rowHeight(rows[0]) : section.tables.length ? keepTogether(section.tables[0]) : 0;
    if (!first) continue;
    need(28 + first); // o título nunca fica sozinho no fim da página
    pdf.text(section.title, LEFT, y + 13, { size: 14, bold: true, color: INK });
    y += 28;
    if (section.kpis.length) drawKpis(section.kpis);
    for (const note of section.notes ?? []) { need(14); pdf.text(note, LEFT, y + 6, { size: 8.5, color: SOFT }); y += 14; }
    if (section.notes?.length) y += 8;
    for (const row of rows) {
      const h = rowHeight(row), half = (WIDTH - 24) / 2;
      need(h);
      row.forEach((c, i) => drawChart(c, LEFT + i * (half + 24), y, c.kind === "ranks" ? half : WIDTH));
      y += h + GAP;
    }
    for (const table of section.tables) { need(keepTogether(table)); drawTable(table); }
  }

  const made = t("reports.pdfGenerated", { at: formatDateTime(meta.generatedAt.toISOString(), locale), by: meta.generatedBy });
  for (let i = 0; i < pdf.pageCount; i++) {
    pdf.goTo(i);
    const at = PAGE.h - 32;
    pdf.line([[LEFT, at - 14], [RIGHT, at - 14]], 0.75, LINE);
    pdf.text(fitText(made, 8, 220), LEFT, at, { size: 8, color: SOFT });
    pdf.text(t("reports.pdfConfidential"), PAGE.w / 2, at, { size: 8, color: SOFT, align: "center" });
    pdf.text(t("reports.pdfPage", { n: i + 1, total: pdf.pageCount }), RIGHT, at, { size: 8, color: SOFT, align: "right" });
  }
  return pdf.toBytes();
}

/** Logo sobre branco, em JPEG (o formato que o PDF guarda sem reprocessar). Sem ele o relatório sai só com o nome. */
async function loadLogo(): Promise<Jpeg | null> {
  try {
    const bitmap = await createImageBitmap(await (await fetch("/logo.png")).blob());
    const canvas = document.createElement("canvas");
    canvas.width = bitmap.width; canvas.height = bitmap.height;
    const ctx = canvas.getContext("2d")!;
    ctx.fillStyle = "#ffffff"; ctx.fillRect(0, 0, canvas.width, canvas.height); ctx.drawImage(bitmap, 0, 0);
    const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, "image/jpeg", 0.92));
    return blob && { jpeg: new Uint8Array(await blob.arrayBuffer()), width: canvas.width, height: canvas.height };
  } catch { return null; }
}

export async function buildReportPdf(sections: Section[], meta: PdfMeta): Promise<Blob> {
  return new Blob([renderReportPdf(sections, meta, await loadLogo()) as BlobPart], { type: "application/pdf" });
}
