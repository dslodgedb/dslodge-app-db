import { LoadFailed } from "@/components/LoadFailed";
import { TriangleAlert } from "lucide-react";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { useAuth } from "@/auth/AuthProvider";
import { useI18n } from "@/i18n";
import { supabase } from "@/lib/supabase";
import { errorKey } from "@/lib/errors";
import { isOutOfRange, parseTemperature } from "@/lib/services";
import { formatDateTime } from "@/lib/time";
import { staffName } from "@/lib/types";
import { useLatestRequest } from "@/lib/useLatestRequest";
import { useStaffList } from "@/lib/useStaffList";
import { LodgeTabs } from "@/components/LodgeTabs";
import { useLodgeState } from "@/lib/activeLodge";
import { Tabs } from "@/components/Tabs";
import { Notice } from "@/components/Notice";
import { CorrectDialog } from "@/components/CorrectDialog";
import { Skeleton } from "@/components/Skeleton";
import { ReportCodeDialog } from "@/components/ReportCodeDialog";
import { useToast } from "@/components/Toast";

type FridgeRow = { id: string; lodge_id: string; name: string; sort_order: number };
type Reading = { corrected_at?: string | null; id: string; fridge_id: string; temperature: string; range_min: string; range_max: string; out_of_range: boolean; note: string | null; recorded_by: string; recorded_at: string; alert_status?: "open" | "handled" | null; alert_handled_by?: string | null; alert_handled_at?: string | null };

/** Alerta aberto fica à vista; o que voltou à faixa sem ninguém tratar, por mais um dia a contar da volta. */
function pendingAlert(readings: Reading[], now: Date): Reading | undefined {
  return readings.find((r) => r.alert_status === "open")
    ?? readings.find((r) => r.out_of_range && r.alert_status === "handled" && !r.alert_handled_by && now.getTime() - new Date(r.alert_handled_at ?? r.recorded_at).getTime() < 86_400_000);
}

/** Fridge / Temperatura (s.8): só a geladeira; fora de 0–5 °C alerta o Manager; salvar conclui a tarefa. */
export function Fridge() {
  const { t, locale } = useI18n();
  const { canWriteLodge, serverOffsetMs } = useAuth();
  const toast = useToast();
  const staffList = useStaffList();
  const [lodgeId, setLodgeId] = useLodgeState();
  const [fridges, setFridges] = useState<FridgeRow[]>([]);
  const [fridgeId, setFridgeId] = useState("");
  const [correcting, setCorrecting] = useState<Reading | null>(null);
  const [allReadings, setReadings] = useState<Reading[] | null>(null);
  const [range, setRange] = useState({ min: 0, max: 5 });
  const [value, setValue] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [alertReport, setAlertReport] = useState<{ code: string; summary: string } | null>(null);
  const [failed, setFailed] = useState(false);
  const begin = useLatestRequest();

  const load = useCallback(async () => {
    const isLatest = begin();
    setReadings(null);
    setFailed(false);
    const [{ data: f, error: e1 }, { data, error: e2 }, { data: r, error: e3 }] = await Promise.all([
      supabase.from("fridges").select("id, lodge_id, name, sort_order").eq("lodge_id", lodgeId).eq("active", true).order("sort_order"),
      supabase.from("fridge_readings").select("id, fridge_id, temperature, range_min, range_max, out_of_range, note, recorded_by, recorded_at, corrected_at, alert_status, alert_handled_by, alert_handled_at").eq("lodge_id", lodgeId).order("recorded_at", { ascending: false }).limit(120),
      supabase.rpc("param_value", { p_key: "fridge.range_celsius", p_lodge: lodgeId }),
    ]);
    if (!isLatest()) return;
    if (e1 || e2 || e3) return setFailed(true); // sem a faixa certa, uma leitura ruim passaria por boa
    const list = (f ?? []) as FridgeRow[];
    setFridges(list);
    setFridgeId((cur) => (list.some((x) => x.id === cur) ? cur : list[0]?.id ?? ""));
    setReadings((data ?? []) as Reading[]);
    const rr = r as { min?: number; max?: number } | null;
    if (rr) setRange({ min: Number(rr.min ?? 0), max: Number(rr.max ?? 5) });
  }, [lodgeId, begin]);

  useEffect(() => {
    void load();
  }, [load]);

  const parsed = parseTemperature(value);
  const readings = allReadings?.filter((r) => r.fridge_id === fridgeId) ?? null;
  const last = readings?.[0];
  const alert = pendingAlert(readings ?? [], new Date(Date.now() + serverOffsetMs));
  const fridge = fridges.find((x) => x.id === fridgeId);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (parsed === null) return setError(t("fridge.blankHint"));
    setBusy(true);
    setError(null);
    const { data: readingId, error: err } = await supabase.rpc("record_fridge_reading", { p_fridge: fridgeId, p_temperature: parsed, p_note: note });
    setBusy(false);
    if (err) return setError(t(errorKey(err)));
    if (isOutOfRange(parsed, range.min, range.max)) {
      toast.error(t("fridge.savedAlert"));
      const { data: row } = await supabase.from("fridge_readings").select("handover_entries(report_code)").eq("id", readingId as string).limit(1);
      const code = (row as { handover_entries?: { report_code?: string } | null }[] | null)?.[0]?.handover_entries?.report_code;
      if (code) setAlertReport({ code, summary: `${fridge?.name ?? ""} · ${parsed.toFixed(1)} °C` });
    } else toast.success(t("fridge.saved"));
    setValue("");
    setNote("");
    await load();
  }

  return (
    <section className="page">
      <header className="page-header">
        <div>
          <span className="eyebrow">{t("fridge.eyebrow")}</span>
          <h1>{t("fridge.title")}</h1>
        </div>
        <LodgeTabs value={lodgeId} onChange={setLodgeId} />
      </header>

      {failed ? <LoadFailed onRetry={() => load()} /> : (
      <>
      {fridges.length > 1 && (
        <Tabs
          label={t("fridge.which")}
          value={fridgeId}
          onChange={setFridgeId}
          items={fridges.map((x) => {
            const l = allReadings?.find((r) => r.fridge_id === x.id);
            return {
              value: x.id,
              label: x.name,
              hint: <small className={`tab-hint ${l?.out_of_range ? "warn-text" : "muted"}`}>{" · "}{l ? `${Number(l.temperature).toFixed(1)} °C` : "—"}</small>,
            };
          })}
        />
      )}

      {alert && (
        <p className="fridge-alert" role="status" aria-label={t("fridge.alert")}>
          <TriangleAlert size={18} aria-hidden="true" />
          <span><strong>{fridge?.name}</strong> · {t(alert.alert_status === "open" ? "fridge.alertOpen" : "fridge.alertBack", { temp: Number(alert.temperature).toFixed(1), time: formatDateTime(alert.recorded_at, locale) })}</span>
        </p>
      )}
      <div className="bento">
        <article className={`bento-tile span-3 temp-tile${last?.out_of_range ? " is-out" : ""}`}>
          <span className="eyebrow">{fridge?.name} · {t("fridge.last")}</span>
          {readings === null ? (
            <Skeleton rows={2} label={t("app.loading")} />
          ) : last ? (
            <>
              <div className="big-number">{Number(last.temperature).toFixed(1)}<small>°C</small></div>
              <p className={last.out_of_range ? "warn-text" : "ok-text"}>{last.out_of_range ? t("fridge.outOfRange") : t("fridge.inRange")}</p>
              <p className="temp-facts">{t("fridge.range", { min: range.min, max: range.max })} · {formatDateTime(last.recorded_at, locale)} · {staffName(staffList.find((s) => s.id === last.recorded_by))}</p>
            </>
          ) : (
            <p className="muted">{t("fridge.none")} {t("fridge.range", { min: range.min, max: range.max })}</p>
          )}
        </article>

        {canWriteLodge(lodgeId) && (
          <form className="bento-tile span-3 form" onSubmit={submit}>
            <label>
              {t("fridge.temperature")}
              <input
                className={`temp-input${parsed !== null && isOutOfRange(parsed, range.min, range.max) ? " is-out" : ""}`}
                inputMode="decimal"
                autoComplete="off"
                required
                placeholder="4.0"
                value={value}
                onChange={(e) => setValue(e.target.value)}
                autoFocus
              />
            </label>
            {parsed !== null && isOutOfRange(parsed, range.min, range.max) && <p className="warn-text small-text">{t("fridge.outOfRange")}</p>}
            <label>
              {t("fridge.note")} <small>({t("app.optional")})</small>
              <input value={note} onChange={(e) => setNote(e.target.value)} />
            </label>
            <p className="hint">{t("fridge.blankHint")}</p>
            <Notice kind="error">{error}</Notice>
            <button type="submit" className="primary" disabled={busy || parsed === null || !fridgeId}>{t("fridge.save")}</button>
          </form>
        )}
      </div>

      <h2 className="section-title">{t("fridge.history")}</h2>
      {readings && readings.length > 0 && (
        <table className="table table-cards fridge-table">
          <tbody>
            {readings.map((r) => (
              <tr key={r.id}>
                <td className="cell-main">
                  <span className={r.out_of_range ? "warn-text" : ""}>{Number(r.temperature).toFixed(1)} °C</span>
                  {r.out_of_range && <span className="tag tag-danger">{t("fridge.outOfRange")}</span>}
                </td>
                <td className="nowrap">{formatDateTime(r.recorded_at, locale)}</td>
                <td>{staffName(staffList.find((s) => s.id === r.recorded_by))}</td>
                <td>{r.note}{r.corrected_at && <span className="tag">{t("corrections.corrected")}</span>}</td>
                <td>{canWriteLodge(lodgeId) && <button className="ghost small" onClick={() => setCorrecting(r)}>{t("corrections.correct")}</button>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      </>
      )}
      {correcting && (
        <CorrectDialog
          title={t("corrections.correctReading")}
          fields={[{ key: "temperature", label: t("fridge.temperature"), value: String(Number(correcting.temperature)), type: "number", step: "0.1" }]}
          onSubmit={(v, reason) => supabase.rpc("correct_fridge_reading", { p_id: correcting.id, p_temperature: parseTemperature(v.temperature), p_reason: reason })}
          onClose={() => setCorrecting(null)}
          onDone={() => { setCorrecting(null); void load(); }}
        />
      )}
      {alertReport && <ReportCodeDialog title={t("report.fridgeAlert")} code={alertReport.code} summary={alertReport.summary} onClose={() => setAlertReport(null)} />}
    </section>
  );
}
