import { Download } from "lucide-react";
import { LoadFailed } from "@/components/LoadFailed";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useI18n, type MessageKey } from "@/i18n";
import { supabase } from "@/lib/supabase";
import { comparisonRange, periodRange, REPORT_CATEGORIES, type PeriodKind } from "@/lib/management";
import { purchasesSection, reportModel, type Purchases, type Report, type SeriesRow } from "@/lib/reportModel";
import { addDays, formatCivilDate, formatDateTime, operationalDay } from "@/lib/time";
import { useAuth } from "@/auth/AuthProvider";
import { useLatestRequest } from "@/lib/useLatestRequest";
import { Dialog } from "@/components/Dialog";
import { Tabs } from "@/components/Tabs";
import { Skeleton } from "@/components/Skeleton";
import { ReportSection } from "@/components/reports/ReportSection";
import { DateInput } from "@/components/DateInput";

type Detail = { ref_id: string; label: string; at: string | null; extra: string | null; lodge_id: string | null };
/** Painel do período: números com comparação, gráficos e tabelas; cada número abre os registros que o formam. */
export function Reports() {
  const { t, locale } = useI18n();
  const { lodges, staff, serverOffsetMs = 0 } = useAuth();
  const [exporting, setExporting] = useState<"idle" | "busy" | "failed">("idle");
  const latest = useLatestRequest();
  // Beta 4.4: período livre (dia, semana, quinzena, mês, intervalo) e casa (uma ou as duas).
  const [kind, setKind] = useState<PeriodKind>("month");
  const [anchor, setAnchor] = useState(() => operationalDay(new Date()));
  const [custom, setCustom] = useState(() => ({ from: addDays(operationalDay(new Date()), -6), to: operationalDay(new Date()) }));
  const [house, setHouse] = useState("both");
  const [category, setCategory] = useState("overview");
  const [purchases, setPurchases] = useState<Purchases | null>(null);
  const [data, setData] = useState<{ report: Report; previous: Report | null; perHouse: Record<string, Report>; series: SeriesRow[]; compared: { from: string; to: string } | null } | null>(null);
  const [failed, setFailed] = useState(false);
  const [purchasesFailed, setPurchasesFailed] = useState(false);
  const [detail, setDetail] = useState<{ metrics: string[]; title: string; rows: Detail[] | null; failed?: boolean } | null>(null);
  const range = periodRange(kind, anchor, custom);
  const selected = house === "both" ? lodges.map((l) => l.id) : [house];
  const key = selected.join(",");
  const today = operationalDay(new Date(Date.now() + serverOffsetMs));
  const compare = comparisonRange(kind, range, today);

  const compareFrom = compare?.from, compareTo = compare?.to;

  const load = useCallback(async () => {
    if (!key) return;
    const isLatest = latest();
    setData(null);
    setFailed(false);
    const ids = key.split(",");
    const period = (lodgeIds: string[], from: string, to: string) => supabase.rpc("report_period", { p_lodges: lodgeIds, p_from: from, p_to: to });
    const [main, series, previous, ...houses] = await Promise.all([
      period(ids, range.from, range.to),
      supabase.rpc("report_series", { p_lodges: ids, p_from: range.from, p_to: range.to }),
      compareFrom && compareTo ? period(ids, compareFrom, compareTo) : Promise.resolve({ data: null, error: null }),
      ...(ids.length > 1 ? ids.map((id) => period([id], range.from, range.to)) : []),
    ]);
    if (!isLatest()) return;
    if ([main, series, previous, ...houses].some((r) => r.error)) return setFailed(true);
    setData({
      report: (main.data ?? {}) as Report, previous: previous.data as Report | null, compared: compareFrom && compareTo ? { from: compareFrom, to: compareTo } : null, series: (series.data ?? []) as SeriesRow[],
      perHouse: Object.fromEntries(houses.map((r, i) => [ids[i], (r.data ?? {}) as Report])),
    });
  }, [key, range.from, range.to, compareFrom, compareTo, latest]);

  useEffect(() => {
    void load();
  }, [load]);

  const latestPurchases = useLatestRequest();
  const loadPurchases = useCallback(async () => {
    const isLatest = latestPurchases();
    setPurchases(null);
    setPurchasesFailed(false);
    const { data, error } = await supabase.rpc("report_purchases", { p_from: range.from, p_to: range.to });
    if (!isLatest()) return;
    if (error) return setPurchasesFailed(true);
    setPurchases((data ?? null) as Purchases | null);
  }, [range.from, range.to, latestPurchases]);
  useEffect(() => {
    if (category === "purchases") void loadPurchases();
  }, [category, loadPurchases]);

  async function openDetail(metrics: string[], title: string) {
    setDetail({ metrics, title, rows: null });
    const results = await Promise.all(metrics.map((m) => supabase.rpc("report_details_period", { p_lodges: key.split(","), p_from: range.from, p_to: range.to, p_metric: m })));
    setDetail(results.some((r) => r.error) ? { metrics, title, rows: null, failed: true } : { metrics, title, rows: results.flatMap((r) => (r.data ?? []) as Detail[]) });
  }

  const short = (id: string | null) => lodges.find((l) => l.id === id)?.short_name ?? "";
  const sections = useMemo(() => (data ? reportModel({ ...data, lodges: lodges.filter((l) => key.split(",").includes(l.id)), t, locale }) : null), [data, lodges, key, t, locale]);
  const section = category === "purchases" ? (purchases ? purchasesSection(purchases, t, locale) : null) : sections?.find((s) => s.key === category) ?? null;

  /** O arquivo traz todas as abas, com os números que estão na tela. */
  async function exportPdf() {
    if (!sections) return;
    setExporting("busy");
    try {
      const { data: bought, error } = await supabase.rpc("report_purchases", { p_from: range.from, p_to: range.to });
      if (error) throw error;
      const { buildReportPdf, pdfFileName } = await import("@/lib/reportPdf");
      const houses = house === "both" ? t("reports.bothHouses") : lodges.find((l) => l.id === house)?.name ?? "", to = addDays(range.to, -1);
      const blob = await buildReportPdf([...sections, ...(bought ? [purchasesSection(bought as Purchases, t, locale)] : [])],
        { houses, from: range.from, to, generatedAt: new Date(Date.now() + serverOffsetMs), generatedBy: staff?.display_name || staff?.full_name || "", t, locale });
      const url = URL.createObjectURL(blob), a = document.createElement("a");
      a.href = url; a.download = pdfFileName(houses, range.from, to);
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
      setExporting("idle");
    } catch { setExporting("failed"); }
  }

  const broken = category === "purchases" ? purchasesFailed : failed;

  return (
    <section className="page">
      <header className="page-header">
        <div>
          <span className="eyebrow">{t("reports.eyebrow")}</span>
          <h1>{t("reports.title")}</h1>
        </div>
        <button type="button" disabled={!sections || exporting === "busy"} onClick={() => void exportPdf()}><Download size={16} aria-hidden="true" />{t(exporting === "busy" ? "reports.exporting" : "reports.exportPdf")}</button>
      </header>
      {exporting === "failed" && <p className="warn-text" role="alert">{t("reports.exportFailed")}</p>}
      <div className="report-filters">
        <Tabs
          label={t("reports.period")}
          value={kind}
          onChange={(v) => setKind(v as PeriodKind)}
          items={(["day", "week", "fortnight", "month", "custom"] as PeriodKind[]).map((k) => ({ value: k, label: t(`reports.p_${k}` as MessageKey) }))}
        />
        {kind === "custom" ? (
          <>
            <label className="inline">{t("vacations.from")}<DateInput value={custom.from} onChange={(v) => v && setCustom({ ...custom, from: v })} /></label>
            <label className="inline">{t("vacations.until")}<DateInput value={custom.to} min={custom.from} onChange={(v) => v && setCustom({ ...custom, to: v })} /></label>
          </>
        ) : (
          <label className="inline">{t("reports.reference")}<DateInput value={anchor} onChange={(v) => v && setAnchor(v)} /></label>
        )}
        {category === "purchases" ? <strong>{t("reports.combined")}</strong> : (
          <Tabs
            label={t("residents.lodge")}
            value={house}
            onChange={setHouse}
            items={[...lodges.map((l) => ({ value: l.id, label: l.name })), { value: "both", label: t("reports.bothHouses") }]}
          />
        )}
        <span className="report-range">{formatCivilDate(range.from, locale)} → {formatCivilDate(addDays(range.to, -1), locale)}</span>
      </div>
      <Tabs label={t("reports.category")} value={category} onChange={setCategory}
        items={["overview", ...REPORT_CATEGORIES.map((c) => c.key)].map((k) => ({ value: k, label: t(`reports.c_${k}` as MessageKey) }))} />
      {broken ? <LoadFailed onRetry={() => (category === "purchases" ? loadPurchases() : load())} />
        : section ? <ReportSection section={section} onOpen={(metrics, title) => void openDetail(metrics, title)} />
        : <div className="card report-loading"><Skeleton rows={6} label={t("app.loading")} /></div>}
      {detail && (
        <Dialog wide title={detail.title} onClose={() => setDetail(null)}>
          {detail.failed ? <LoadFailed onRetry={() => openDetail(detail.metrics, detail.title)} /> : detail.rows === null ? <Skeleton rows={4} label={t("app.loading")} /> : detail.rows.length === 0 ? <p className="muted">{t("reports.noDetails")}</p> : (
            <table className="table table-cards">
              <tbody>
                {detail.rows.map((r) => (
                  <tr key={r.ref_id}>
                    <td className="cell-main">{r.label}</td>
                    <td><span className="chip">{short(r.lodge_id)}</span></td>
                    <td className="nowrap">{r.at ? formatDateTime(r.at, locale) : ""}</td>
                    <td className="muted">{r.extra}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Dialog>
      )}
    </section>
  );
}
