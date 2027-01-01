// O mesmo modelo alimenta a tela e o PDF: números, comparação com o período anterior, gráficos e tabelas.
import { describe, expect, it } from "vitest";
import { translate } from "@/i18n";
import { niceTicks, purchasesSection, reportModel, type ReportInput, type SeriesRow } from "./reportModel";

const t = ((k: string, v?: Record<string, string | number>) => translate("en-IE", k, v)) as ReportInput["t"];
const lodges = [{ id: "a", code: "AMIENS", name: "Amiens St.", short_name: "Amiens" }, { id: "c", code: "CONNOLLY", name: "Connolly", short_name: "Connolly" }];
const rep = (o: object = {}, m: object = {}) => ({
  order: ["occupancy", "maintenance", "no_shows", "warnings", "dinner", "laundry", "hours", "movements"],
  occupancy: { beds_total: 74, occupied: 33, average_occupancy: 33.3, admissions: 12, outs: 4, bed_changes: 2, ...o },
  maintenance: { opened: 9, resolved: 6, by_priority: { low: 1, urgent: 3, normal: 5 }, by_location: [{ location: "Room 2", count: 4 }], ...m },
  no_shows: { total: 5 }, warnings: { warning: 6, final_warning: 1 }, dinner: null, laundry: { uses: 30 },
  hours: { planned_minutes: 1440, effective_minutes: 1500 }, movements: { admissions: 12, outs: 4, bed_changes: 2 },
});
const empty = { occupancy: { average_occupancy: 0, admissions: 0, outs: 0 }, maintenance: { opened: 0 }, no_shows: { total: 0 }, warnings: { warning: 0, final_warning: 0 } };
const day = (i: number) => new Date(Date.UTC(2026, 11, i)).toISOString().slice(0, 10);
const rows = (n: number, f: Partial<SeriesRow> = {}): SeriesRow[] => Array.from({ length: n }, (_, i) => ["a", "c"].map((lodge_id) => ({
  day: day(i + 1), lodge_id, occupied: lodge_id === "a" ? 20 : 13, admissions: 1, outs: 0, no_shows: 0, warnings: 0, maintenance_opened: 0, maintenance_resolved: 0, dinners: 0, ...f }))).flat();
const input = (x: Partial<ReportInput> = {}): ReportInput => ({ report: rep(), previous: rep({ average_occupancy: 30, admissions: 12, outs: 7 }, { opened: 4 }), compared: { from: "2026-11-01", to: "2026-12-01" }, perHouse: { a: rep({ admissions: 7 }), c: rep({ admissions: 5 }) }, series: rows(3), lodges, t, locale: "en-IE", ...x });
const section = (x: Partial<ReportInput>, key: string) => reportModel(input(x)).find((s) => s.key === key)!;

describe("números principais", () => {
  it("seis números, com a comparação ao período anterior e quem formou cada um", () => {
    const k = section({}, "overview").kpis;
    expect(k.map((x) => [x.label, x.value, x.delta?.text, x.delta?.tone])).toEqual([
      ["Average occupied", "33.3", "+3.3 vs previous", "flat"],
      ["Admissions", "12", "Same as previous", "flat"],
      ["Cancelled beds", "4", "-3 vs previous", "good"],
      ["No Shows", "5", "Same as previous", "flat"],
      ["Warnings", "7", "Same as previous", "flat"],
      ["Maintenance opened", "9", "+5 vs previous", "bad"],
    ]);
    expect(k[0].note).toBe("45% of 74 beds");
    expect(k[1].split).toBe("Amiens\u00a07 · Connolly\u00a05");
    expect(k[4].metrics).toEqual(["warnings.warning", "warnings.final_warning"]);
    expect(k[0].metrics).toEqual([]);
  });
  it("sem dados no período anterior não há comparação; período em andamento diz com o que compara", () => {
    for (const previous of [null, empty]) expect(section({ previous }, "overview").kpis.every((k) => k.delta === null)).toBe(true);
    expect(section({}, "overview").notes).toEqual(["Previous: 01/11/2026 to 30/11/2026."]);
    expect(section({ previous: empty }, "overview").notes).toEqual([]);
  });
  it("uma casa só não repete o número dela", () => {
    expect(section({ perHouse: {}, lodges: [lodges[0]] }, "overview").kpis.every((k) => k.split === null)).toBe(true);
  });
});

describe("gráficos", () => {
  it("ocupação por dia, uma linha por casa com a cor da casa; admissões e saídas somam as casas", () => {
    const [occ, mov] = section({}, "overview").charts;
    expect(occ).toMatchObject({ kind: "line", title: "Occupied beds per day", empty: false });
    if (occ.kind === "ranks" || mov.kind === "ranks") throw new Error("gráfico errado");
    expect(occ.series).toEqual([{ name: "Amiens St.", tone: "amiens", values: [20, 20, 20] }, { name: "Connolly", tone: "connolly", values: [13, 13, 13] }]);
    expect(occ.x.map((x) => x.short)).toEqual(["01/12", "02/12", "03/12"]);
    expect(mov).toMatchObject({ kind: "columns", series: [{ name: "Admissions", values: [2, 2, 2] }, { name: "Cancelled beds", values: [0, 0, 0] }] });
  });
  it("a cor é da casa, não da posição", () => {
    const c = section({ lodges: [lodges[1]], perHouse: {} }, "overview").charts[0];
    expect(c.kind !== "ranks" && c.series.map((s) => s.tone)).toEqual(["connolly"]);
  });
  it("sem registros, o gráfico se declara vazio", () => {
    expect(section({ series: rows(3, { admissions: 0 }) }, "overview").charts.map((c) => c.empty)).toEqual([false, true]);
    expect(section({ series: [] }, "overview").charts.every((c) => c.empty)).toBe(true);
  });
  it("um dia só compara as casas em barras, sem linha de um ponto", () => {
    const charts = section({ series: rows(1) }, "overview").charts;
    expect(charts[0]).toMatchObject({ kind: "ranks", items: [{ label: "Amiens St.", value: 20 }, { label: "Connolly", value: 13 }] });
    expect(charts[1]).toMatchObject({ kind: "ranks", items: [{ label: "Admissions", value: 2 }, { label: "Cancelled beds", value: 0 }] });
  });
  it("período longo agrupa por semana: soma o movimento e faz a média da ocupação", () => {
    const [occ, mov] = section({ series: rows(70) }, "overview").charts;
    if (occ.kind === "ranks" || mov.kind === "ranks") throw new Error("gráfico errado");
    expect(occ.title).toBe("Occupied beds, weekly average");
    expect(occ.x).toHaveLength(10);
    expect(occ.x[1].full).toBe("Week of 08/12/2026");
    expect(occ.series[0].values[0]).toBe(20);
    expect(mov.series[0].values[0]).toBe(14);
  });
  it("manutenção: abertas e resolvidas por dia, prioridades na ordem de urgência e locais", () => {
    const c = section({}, "maintenance").charts;
    expect(c.map((x) => x.title)).toEqual(["Maintenance per day", "By priority", "Top locations"]);
    expect(c[1].kind === "ranks" && c[1].items.map((i) => [i.label, i.value])).toEqual([["Urgent", 3], ["Normal", 5], ["Low", 1]]);
  });
});

describe("tabelas", () => {
  it("total e cada casa em colunas, com os registros de origem; serviço que não existe fica fora", () => {
    const s = section({}, "occupancy");
    expect(s.tables.map((x) => x.title)).toEqual(["Bed occupancy"]);
    expect(s.tables[0].columns).toEqual(["Total", "Amiens", "Connolly"]);
    expect(s.tables[0].rows.find((r) => r.label === "Admissions")).toEqual({ label: "Admissions", metric: "occupancy.admissions", cells: ["12", "7", "5"] });
    expect(section({}, "services").tables.map((x) => x.title)).toEqual(["Laundry"]);
    expect(section({ perHouse: {} }, "occupancy").tables[0].columns).toEqual(["Total"]);
  });
  it("as seções seguem a ordem das abas", () => {
    expect(reportModel(input()).map((s) => s.key)).toEqual(["overview", "occupancy", "presence", "maintenance", "services", "hours"]);
  });
});

it("escala redonda a partir do zero, só números inteiros", () => {
  expect(niceTicks(0)).toEqual([0, 1]);
  expect(niceTicks(3)).toEqual([0, 1, 2, 3]);
  expect(niceTicks(33)).toEqual([0, 10, 20, 30, 40]);
  expect(niceTicks(1234)).toEqual([0, 500, 1000, 1500]);
});

describe("compras", () => {
  const data = { orders: 2, placed: 1, by_status: { created: 1, placed: 0, awaiting: 0, delivered: 1 }, items: 40, total: 123.45, lines_without_price: 3, by_category: [{ category: "Dairy & Chilled", total: 80, items: 20 }], top_items: [{ name: "Milk", qty: 18, total: 23.22 }] };
  it("números, situação, gasto por categoria e avisos no mesmo formato das outras", () => {
    const s = purchasesSection(data, t, "en-IE");
    expect(s.kpis.map((k) => [k.label, k.value])).toEqual([["Orders", "2"], ["Items bought", "40"], ["Spent", "€123.45"]]);
    expect(s.charts.map((c) => c.kind === "ranks" && c.items.map((i) => [i.label, i.text]))).toEqual([[["Dairy & Chilled", "€80.00"]], [["Milk × 18", "€23.22"]]]);
    expect(s.tables[0].rows.map((r) => r.cells[0])).toEqual(["1", "0", "0", "1"]);
    expect(s.notes).toEqual(["3 line(s) without a price are not in the total.", "Purchases are one order for both houses. The house filter doesn't apply."]);
  });
});
