import type { MessageKey, Vars } from "@/i18n";
import { blocksOf, breakdownLabelKey, detailMetric, formatEUR, formatMetric, orderedMetrics, REPORT_CATEGORIES, reportBlocks } from "./management";
import { addDays, formatCivilDate } from "./time";

/** Uma linha de report_series: uma casa num dia operacional. */
export type SeriesRow = {
  day: string; lodge_id: string; occupied: number; admissions: number; outs: number; no_shows: number; warnings: number;
  maintenance_opened: number; maintenance_resolved: number; dinners: number;
};
export type Report = Record<string, unknown>;
type House = { id: string; code: string; name: string; short_name: string };

/** Cor com significado fixo: a casa tem sempre a mesma; "one" e "two" são para contagens. */
export type Tone = "amiens" | "connolly" | "one" | "two";
export type Kpi = { key: string; label: string; value: string; note: string | null; split: string | null; metrics: string[]; delta: { text: string; tone: "good" | "bad" | "flat" } | null };
export type ChartSeries = { name: string; tone: Tone; values: number[] };
export type XLabel = { short: string; full: string };
export type TimeChart = { key: string; title: string; empty: boolean; kind: "line" | "columns"; x: XLabel[]; series: ChartSeries[] };
export type RankChart = { key: string; title: string; empty: boolean; kind: "ranks"; items: { label: string; value: number; text: string; tone: Tone }[] };
export type Chart = TimeChart | RankChart;
export type Table = { key: string; title: string; columns: string[]; rows: { label: string; metric: string | null; cells: string[] }[] };
export type Section = { key: string; title: string; kpis: Kpi[]; charts: Chart[]; tables: Table[]; notes?: string[] };
export type ReportInput = {
  report: Report; previous: Report | null; compared: { from: string; to: string } | null; perHouse: Record<string, Report>; series: SeriesRow[]; lodges: House[];
  t: (key: MessageKey, vars?: Vars) => string; locale: string;
};

const num = (r: Report | null | undefined, block: string, key: string): number => Number((r?.[block] as Record<string, unknown> | null | undefined)?.[key] ?? 0) || 0;
const sum = (v: number[]) => v.reduce((a, b) => a + b, 0);
const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const round1 = (n: number) => Math.round(n * 10) / 10;

/** Marcas do eixo, do zero a um número redondo acima do maior valor; só inteiros. */
export function niceTicks(max: number): number[] {
  if (max <= 0) return [0, 1];
  const raw = max / 4, p = 10 ** Math.floor(Math.log10(raw));
  const step = Math.max(1, [1, 2, 5, 10].map((m) => m * p).find((s) => s >= raw) ?? 10 * p);
  return Array.from({ length: Math.ceil(max / step) + 1 }, (_, i) => i * step);
}

/** Até quantos dias o gráfico mostra dia a dia; acima disso, semanas. */
const MAX_DAYS = 45;

const KPIS: { key: string; label: MessageKey; of: (r: Report | null) => number; metrics: string[]; upIsBad: boolean }[] = [
  { key: "average_occupancy", label: "reports.k_average", of: (r) => num(r, "occupancy", "average_occupancy"), metrics: [], upIsBad: false },
  { key: "admissions", label: "reports.k_admissions", of: (r) => num(r, "occupancy", "admissions"), metrics: ["occupancy.admissions"], upIsBad: false },
  { key: "outs", label: "reports.k_outs", of: (r) => num(r, "occupancy", "outs"), metrics: ["occupancy.outs"], upIsBad: true },
  { key: "no_shows", label: "reports.k_noShows", of: (r) => num(r, "no_shows", "total"), metrics: ["no_shows.total"], upIsBad: true },
  { key: "warnings", label: "reports.k_warnings", of: (r) => num(r, "warnings", "warning") + num(r, "warnings", "final_warning"), metrics: ["warnings.warning", "warnings.final_warning"], upIsBad: true },
  { key: "maintenance", label: "reports.k_maintenance", of: (r) => num(r, "maintenance", "opened"), metrics: ["maintenance.opened"], upIsBad: true },
];

/** Tudo o que o relatório mostra, já com os textos: a tela e o PDF desenham este mesmo modelo. */
export function reportModel({ report, previous, compared, perHouse, series, lodges, t, locale }: ReportInput): Section[] {
  const fmt = (n: number) => new Intl.NumberFormat(locale, { maximumFractionDigits: 1 }).format(n);
  const houses = lodges.filter((l) => perHouse[l.id]);
  const split = (of: (r: Report) => string) => (houses.length > 1 ? houses.map((l) => `${l.short_name}\u00a0${of(perHouse[l.id])}`).join(" · ") : null);
  const comparable = !!previous && KPIS.some((k) => k.of(previous) > 0);
  const tone = (l: House): Tone => (l.code.toUpperCase().includes("CONNOLLY") ? "connolly" : "amiens");

  const kpis = KPIS.map((k): Kpi => {
    const value = k.of(report), diff = comparable ? round1(value - k.of(previous)) : 0, beds = num(report, "occupancy", "beds_total");
    return {
      key: k.key, label: t(k.label), value: fmt(value), metrics: value > 0 ? k.metrics : [],
      note: k.key === "average_occupancy" && beds > 0 ? t("reports.ofBeds", { pct: Math.round((value / beds) * 100), total: beds }) : null,
      split: split((r) => fmt(k.of(r))),
      delta: !comparable ? null : diff === 0 ? { text: t("reports.samePrevious"), tone: "flat" }
        : { text: t("reports.vsPrevious", { delta: `${diff > 0 ? "+" : "-"}${fmt(Math.abs(diff))}` }), tone: k.upIsBad ? (diff > 0 ? "bad" : "good") : "flat" },
    };
  });

  const days = [...new Set(series.map((r) => r.day))].sort();
  const weekly = days.length > MAX_DAYS;
  const groups = weekly ? Array.from({ length: Math.ceil(days.length / 7) }, (_, i) => days.slice(i * 7, i * 7 + 7)) : days.map((d) => [d]);
  const x = groups.map(([d]): XLabel => {
    const full = formatCivilDate(d, locale);
    return { short: full.slice(0, 5), full: weekly ? t("reports.weekOf", { date: full }) : full };
  });
  const index = new Map(series.map((r) => [`${r.day}|${r.lodge_id}`, r]));
  const at = (d: string, id: string, f: keyof SeriesRow) => Number(index.get(`${d}|${id}`)?.[f] ?? 0);
  const counts = (f: keyof SeriesRow) => groups.map((g) => sum(g.flatMap((d) => lodges.map((l) => at(d, l.id, f)))));

  const rank = (key: string, title: string, items: [string, number, string?, Tone?][]): RankChart =>
    ({ key, title, kind: "ranks", empty: items.every(([, v]) => v <= 0), items: items.map(([label, value, text, c]) => ({ label, value, text: text ?? fmt(value), tone: c ?? "one" })) });
  const time = (key: string, title: string, kind: "line" | "columns", s: ChartSeries[]): Chart =>
    groups.length === 1 ? rank(key, title, s.map((l) => [l.name, l.values[0], undefined, l.tone]))
      : { key, title, kind, x, series: s, empty: s.every((l) => l.values.every((v) => v === 0)) };
  const per = (name: string) => (groups.length === 1 ? name : t(weekly ? "reports.perWeek" : "reports.perDay", { name }));

  const occupancy = time("occupancy", t(groups.length === 1 ? "reports.occOne" : weekly ? "reports.occWeek" : "reports.occDay"), "line",
    lodges.map((l) => ({ name: l.name, tone: tone(l), values: groups.map((g) => round1(sum(g.map((d) => at(d, l.id, "occupied"))) / g.length)) })));
  const two = (key: string, title: string, a: [MessageKey, keyof SeriesRow], b: [MessageKey, keyof SeriesRow]) =>
    time(key, per(title), "columns", [{ name: t(a[0]), tone: "one", values: counts(a[1]) }, { name: t(b[0]), tone: "two", values: counts(b[1]) }]);

  const block = (k: string) => (report[k] ?? null) as Record<string, unknown> | null;
  const breakdown = (field: string, entries: [string, number][]): [string, number][] => entries.map(([n, v]) => {
    const key = breakdownLabelKey(field, n);
    return [key ? t(key) : n, Number(v) || 0];
  });
  const priorities = (block("maintenance")?.by_priority ?? {}) as Record<string, number>;
  const locations = (block("maintenance")?.by_location ?? []) as { location: string; count: number }[];
  const reasons = (block("late_entries")?.by_reason ?? {}) as Record<string, number>;
  const hours = (k: string) => num(report, "hours", k);

  const charts: Record<string, Chart[]> = {
    overview: [occupancy, two("movement", t("reports.movement"), ["reports.k_admissions", "admissions"], ["reports.k_outs", "outs"])],
    occupancy: [occupancy],
    presence: [
      two("conduct", t("reports.conduct"), ["reports.k_noShows", "no_shows"], ["reports.k_warnings", "warnings"]),
      rank("by_reason", t("reports.byReason"), breakdown("by_reason", Object.entries(reasons).sort((a, b) => b[1] - a[1]))),
    ],
    maintenance: [
      two("maintenance", t("reports.c_maintenance"), ["reports.s_opened", "maintenance_opened"], ["reports.s_resolved", "maintenance_resolved"]),
      rank("by_priority", t("reports.byPriority"), breakdown("by_priority", ["urgent", "normal", "low"].map((p) => [p, priorities[p] ?? 0]))),
      rank("by_location", t("reports.byLocation"), locations.map((l) => [l.location, Number(l.count)])),
    ],
    services: block("dinner") ? [time("dinners", per(t("reports.dinners")), "columns", [{ name: t("reports.dinners"), tone: "one", values: counts("dinners") }])] : [],
    hours: [rank("hours", t("reports.hoursChart"), ([["reports.s_planned", "planned_minutes", "one"], ["reports.s_worked", "effective_minutes", "two"]] as const)
      .map(([label, k, c]) => [t(label), hours(k), formatMetric(k, hours(k), locale), c]))],
  };

  const blocks = reportBlocks(report as Report & { order?: string[] });
  const table = (key: string, data: Record<string, unknown>): Table => ({
    key, title: t(`reports.b_${key}` as MessageKey),
    columns: [t("reports.total"), ...(houses.length > 1 ? houses.map((l) => l.short_name) : [])],
    rows: orderedMetrics(key, data).map(([k, v]) => ({
      label: capital(t(`reports.m_${k}` as MessageKey)), metric: Number(v) > 0 ? detailMetric(key, k) : null,
      cells: [formatMetric(k, v, locale), ...(houses.length > 1 ? houses.map((l) => {
        const own = (perHouse[l.id][key] as Record<string, unknown> | null)?.[k];
        return typeof own === "number" || typeof own === "string" ? formatMetric(k, own, locale) : "–";
      }) : [])],
    })),
  });

  return [
    { key: "overview", title: t("reports.c_overview"), kpis, charts: charts.overview, tables: [],
      notes: comparable && compared ? [t("reports.previousIs", { from: formatCivilDate(compared.from, locale), to: formatCivilDate(addDays(compared.to, -1), locale) })] : [] },
    ...REPORT_CATEGORIES.filter((c) => c.blocks.length > 0).map((c) => ({
      key: c.key, title: t(`reports.c_${c.key}` as MessageKey), kpis: [], charts: charts[c.key] ?? [], tables: blocksOf(c.key, blocks).map((b) => table(b.key, b.data)),
    })),
  ];
}

export type Purchases = {
  orders: number; placed: number; by_status?: Partial<Record<"created" | "placed" | "awaiting" | "delivered", number>>; items: number; total: number; lines_without_price: number;
  by_category: { category: string; total: number; items: number }[]; top_items: { name: string; qty: number; total: number }[];
};

/** Compras do período: um pedido só para as duas casas. */
export function purchasesSection(data: Purchases, t: ReportInput["t"], locale: string): Section {
  const plain = (key: string, label: MessageKey, value: string): Kpi => ({ key, label: t(label), value, note: null, split: null, metrics: [], delta: null });
  const ranks = (key: string, title: MessageKey, items: [string, number][]): RankChart => ({
    key, title: t(title), kind: "ranks", empty: items.length === 0, items: items.map(([label, v]) => ({ label, value: v, text: formatEUR(v, locale), tone: "one" })) });
  return {
    key: "purchases", title: t("reports.c_purchases"),
    kpis: [plain("orders", "reports.k_orders", formatMetric("orders", data.orders, locale)), plain("items", "reports.k_items", formatMetric("items", data.items, locale)), plain("total", "reports.k_spent", formatEUR(Number(data.total), locale))],
    charts: [ranks("by_category", "reports.p_byCategory", data.by_category.map((c) => [c.category, Number(c.total)])),
      ranks("top_items", "reports.p_top", data.top_items.map((i) => [`${i.name} × ${i.qty}`, Number(i.total)]))],
    tables: [{ key: "status", title: t("reports.p_status"), columns: [t("reports.total")],
      rows: (["created", "placed", "awaiting", "delivered"] as const).map((s) => ({ label: t(`purchases.s${s[0].toUpperCase()}${s.slice(1)}` as MessageKey), metric: null, cells: [String(data.by_status?.[s] ?? 0)] })) }],
    notes: [...(data.lines_without_price > 0 ? [t("reports.p_missing", { n: data.lines_without_price })] : []), t("reports.p_note")],
  };
}
