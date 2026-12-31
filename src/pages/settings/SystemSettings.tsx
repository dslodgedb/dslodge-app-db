import { useCallback, useEffect, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { Plus, X } from "lucide-react";
import { useI18n, type MessageKey } from "@/i18n";
import { supabase } from "@/lib/supabase";
import { errorKey } from "@/lib/errors";
import { Notice } from "@/components/Notice";
import { Skeleton } from "@/components/Skeleton";
import { useToast } from "@/components/Toast";
import { TimeInput } from "@/components/TimeInput";

type Row = { key: string; value: unknown; valid_from: string; lodge_id: string | null };
type Params = Record<string, unknown>;

/** Valor vigente de cada parâmetro geral (o mais recente que já começou). */
export function currentParams(rows: Row[], now = new Date()): Params {
  const out: Params = {};
  const seen: Record<string, string> = {};
  for (const r of rows) {
    if (r.lodge_id !== null || new Date(r.valid_from) > now) continue;
    if (!seen[r.key] || r.valid_from > seen[r.key]) { out[r.key] = r.value; seen[r.key] = r.valid_from; }
  }
  return out;
}

/** Seção com o próprio botão Salvar: grava só os parâmetros que ela controla. */
function Section({ id, title, hint, values, children, onSave }: {
  id: string; values: unknown; title: MessageKey; hint: MessageKey; children: ReactNode; onSave: () => Promise<void>;
}) {
  const { t } = useI18n();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // O botão só acende quando algo desta seção mudou; as outras guardam o que ainda não foi salvo.
  const now = JSON.stringify(values);
  const [saved, setSaved] = useState(now);
  async function save() {
    setBusy(true);
    setError(null);
    try {
      await onSave();
      setSaved(now);
      toast.success(t("settings.saved"));
    } catch (e) {
      setError(t(errorKey(e as { message: string })));
    }
    setBusy(false);
  }
  return (
    <section className="card system-section" aria-labelledby={`${id}-h`}>
      <h2 className="section-title" id={`${id}-h`}>{t(title)}</h2>
      <p className="hint">{t(hint)}</p>
      <div className="system-fields">{children}</div>
      <Notice kind="error">{error}</Notice>
      <button type="button" className="primary" disabled={busy || now === saved} onClick={() => void save()}>{busy ? t("app.saving") : t("app.save")}</button>
    </section>
  );
}

async function setParam(key: string, value: unknown) {
  const { error } = await supabase.rpc("set_system_parameter", { p_key: key, p_value: value });
  if (error) throw error;
}

function NumberField({ label, value, onChange, unit, step = 1 }: { label: MessageKey; unit?: string; value: string; onChange: (v: string) => void; step?: number }) {
  const { t } = useI18n();
  return (
    <label className="filter-field">
      <span>{t(label)}</span>
      <span className="unit-field">
        <input type="number" inputMode="decimal" step={step} value={value} onChange={(e) => onChange(e.target.value)} />
        {unit && <span className="unit">{unit}</span>}
      </span>
    </label>
  );
}

function TimeField({ label, value, onChange }: { label: MessageKey; value: string; onChange: (v: string) => void }) {
  const { t } = useI18n();
  return (
    <label className="filter-field">
      <span>{t(label)}</span>
      <TimeInput value={value} onChange={onChange} />
    </label>
  );
}

function TimeList({ times, onChange, inputLabel, addLabel }: { times: string[]; onChange: (t: string[]) => void; inputLabel: MessageKey; addLabel: MessageKey }) {
  const { t } = useI18n();
  const [draft, setDraft] = useState("");
  const add = () => {
    if (!/^\d{2}:\d{2}$/.test(draft) || times.includes(draft)) return;
    onChange([...times, draft].sort());
    setDraft("");
  };
  return (
    <div className="time-list">
      <div className="chip-row">
        {times.map((x) => (
          <span className="filter-chip" key={x}>
            {x}
            <button type="button" aria-label={t("settings.removeTime", { time: x })} onClick={() => onChange(times.filter((y) => y !== x))}><X size={12} aria-hidden="true" /></button>
          </span>
        ))}
      </div>
      <div className="inline">
        <TimeInput aria-label={t(inputLabel)} value={draft} onChange={setDraft} />
        <button type="button" aria-label={t(addLabel)} onClick={add}><Plus size={14} aria-hidden="true" /> {t("settings.addTime")}</button>
      </div>
    </div>
  );
}

const num = (v: string) => (v.trim() === "" ? NaN : Number(v.replace(",", ".")));

/** Configurações do sistema (só Admin): parâmetros reais, cada um validado no banco. */
export function SystemSettings() {
  const { t } = useI18n();
  const [p, setP] = useState<Params | null>(null);

  const load = useCallback(async () => {
    const { data } = await supabase.from("parameters").select("key, value, valid_from, lodge_id").is("lodge_id", null).order("valid_from", { ascending: false });
    setP(currentParams((data ?? []) as Row[]));
  }, []);
  useEffect(() => { void load(); }, [load]);

  if (!p) return <div className="card"><Skeleton rows={6} label={t("app.loading")} /></div>;
  return <SystemForms p={p} />;
}

function SystemForms({ p }: { p: Params }) {
  const { t } = useI18n();
  const str = (v: unknown, d = "") => (v === undefined || v === null ? d : String(v));
  const [checks, setChecks] = useState<string[]>((p["presence.check_times"] as string[]) ?? []);
  const [checkWindow, setCheckWindow] = useState(str(p["presence.check_window_minutes"], "60"));
  const [rounds, setRounds] = useState<string[]>((p["rounds.hours"] as string[]) ?? []);
  const fr = (p["fridge.range_celsius"] as { min: number; max: number }) ?? { min: 0, max: 5 };
  const [fMin, setFMin] = useState(str(fr.min));
  const [fMax, setFMax] = useState(str(fr.max));
  const dl = (p["maintenance.default_deadline_hours"] as { urgent: number; normal: number; low: number }) ?? { urgent: 24, normal: 168, low: 720 };
  const [dUrgent, setDUrgent] = useState(str(dl.urgent));
  const [dNormal, setDNormal] = useState(str(dl.normal));
  const [dLow, setDLow] = useState(str(dl.low));
  const [reminder, setReminder] = useState(str(p["maintenance.reminder_hours"]));
  const [correction, setCorrection] = useState(str(p["records.correction_window_hours"]));
  const [noShow, setNoShow] = useState(str(p["presence.no_show_monthly_alert"]));
  const [expiryDays, setExpiryDays] = useState(str(p["delivery.expiry_alert_days"], "2"));
  const [dayStart, setDayStart] = useState((p["shift.day_start"] as string) ?? "07:00");
  const [nightStart, setNightStart] = useState((p["shift.night_start"] as string) ?? "19:00");
  const [reuseDays, setReuseDays] = useState(str(p["reports.reuse_window_days"], "7"));
  const [retype, setRetype] = useState(p["warnings.require_code_retype"] !== false);

  return (
    <div className="settings-grid system-grid">
      <p className="hint settings-wide">{t("settings.systemHint")} <Link to="/audit?module=settings">{t("settings.changeHistory")}</Link></p>

      <Section id="s-checks" values={[checks, checkWindow]} title="settings.sRoomCheck" hint="settings.sRoomCheckHint" onSave={async () => {
          await setParam("presence.check_times", checks);
          await setParam("presence.check_window_minutes", num(checkWindow));
        }}>
        <TimeList times={checks} onChange={setChecks} inputLabel="settings.newCheckTime" addLabel="settings.addCheckTime" />
        <NumberField label="settings.checkWindow" unit={t("settings.unitMinutes")} value={checkWindow} onChange={setCheckWindow} />
      </Section>

      <Section id="s-shifts" values={[dayStart, nightStart]} title="settings.sShifts" hint="settings.sShiftsHint" onSave={async () => {
          await setParam("shift.night_start", nightStart);
          await setParam("shift.day_start", dayStart);
        }}>
        <TimeField label="settings.dayStart" value={dayStart} onChange={setDayStart} />
        <TimeField label="settings.nightStart" value={nightStart} onChange={setNightStart} />
      </Section>

      <Section id="s-rounds" values={rounds} title="settings.sRounds" hint="settings.sRoundsHint" onSave={() => setParam("rounds.hours", rounds)}>
        <TimeList times={rounds} onChange={setRounds} inputLabel="settings.newRoundTime" addLabel="settings.addRoundTime" />
      </Section>

      <Section id="s-fridges" values={[fMin, fMax]} title="settings.sFridges" hint="settings.sFridgesHint" onSave={() => setParam("fridge.range_celsius", { min: num(fMin), max: num(fMax) })}>
        <NumberField label="settings.fridgeMin" unit={"°C"} value={fMin} onChange={setFMin} step={0.5} />
        <NumberField label="settings.fridgeMax" unit={"°C"} value={fMax} onChange={setFMax} step={0.5} />
      </Section>

      <Section id="s-deliveries" values={expiryDays} title="settings.sDeliveries" hint="settings.sDeliveriesHint" onSave={() => setParam("delivery.expiry_alert_days", num(expiryDays))}>
        <NumberField label="settings.expiryDays" unit={t("settings.unitDays")} value={expiryDays} onChange={setExpiryDays} />
      </Section>

      <Section id="s-maint" values={[dUrgent, dNormal, dLow, reminder]} title="settings.sMaintenance" hint="settings.sMaintenanceHint"
        onSave={async () => {
          await setParam("maintenance.default_deadline_hours", { urgent: num(dUrgent), normal: num(dNormal), low: num(dLow) });
          await setParam("maintenance.reminder_hours", num(reminder));
        }}>
        <NumberField label="settings.deadlineUrgent" unit={t("settings.unitHours")} value={dUrgent} onChange={setDUrgent} />
        <NumberField label="settings.deadlineNormal" unit={t("settings.unitHours")} value={dNormal} onChange={setDNormal} />
        <NumberField label="settings.deadlineLow" unit={t("settings.unitHours")} value={dLow} onChange={setDLow} />
        <NumberField label="settings.reminderHours" unit={t("settings.unitHours")} value={reminder} onChange={setReminder} />
      </Section>

      <Section id="s-records" values={[correction, noShow]} title="settings.sRecords" hint="settings.sRecordsHint"
        onSave={async () => {
          await setParam("records.correction_window_hours", num(correction));
          await setParam("presence.no_show_monthly_alert", num(noShow));
        }}>
        <NumberField label="settings.correctionWindow" unit={t("settings.unitHours")} value={correction} onChange={setCorrection} />
        <NumberField label="settings.noShowAlert" unit={t("settings.unitShows")} value={noShow} onChange={setNoShow} />
      </Section>

      <Section id="s-reports" values={[reuseDays, retype]} title="settings.sReports" hint="settings.sReportsHint"
        onSave={async () => {
          await setParam("reports.reuse_window_days", num(reuseDays));
          await setParam("warnings.require_code_retype", retype);
        }}>
        <NumberField label="report.windowDays" unit={t("settings.unitDays")} value={reuseDays} onChange={setReuseDays} />
        <label className="filter-field">
          <span>{t("report.retypeSetting")}</span>
          <input type="checkbox" checked={retype} onChange={(e) => setRetype(e.target.checked)} />
        </label>
      </Section>
    </div>
  );
}
