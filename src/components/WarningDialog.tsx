import { useEffect, useState, type FormEvent } from "react";
import { useI18n, type MessageKey } from "@/i18n";
import { supabase } from "@/lib/supabase";
import { errorKey } from "@/lib/errors";
import { roomLabel } from "@/lib/rooms";
import { residentName, type BedOccupancy } from "@/lib/types";
import { Dialog, DialogCancel } from "./Dialog";
import { Notice } from "./Notice";
import { Tabs } from "./Tabs";
import { ReportCodeDialog } from "./ReportCodeDialog";

export type WarningType = "warning" | "final_warning";
export const WARNING_LABEL: Record<WarningType, MessageKey> = {
  warning: "warnings.t_warning",
  final_warning: "warnings.t_final_warning",
};

/** Registrar Warning (s.7): ligado à anotação do Handover e ao perfil; qualquer usuário registra. */
export function WarningDialog({
  residents,
  initialStay,
  onClose,
  onDone,
}: {
  residents: BedOccupancy[];
  initialStay?: string;
  onClose: () => void;
  onDone: () => void;
}) {
  const { t } = useI18n();
  const [stayId, setStayId] = useState(initialStay ?? "");
  const [type, setType] = useState<WarningType>("warning");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [useExisting, setUseExisting] = useState(false);
  const [existingId, setExistingId] = useState("");
  const [reports, setReports] = useState<{ id: string; report_code: string; body: string }[] | null>(null);
  const [recorded, setRecorded] = useState<{ id: string; code: string; needs: boolean; summary: string } | null>(null);
  const stay = residents.find((b) => b.stay_id === stayId);
  const lodgeOfStay = stay?.lodge_id;

  useEffect(() => {
    setExistingId("");
    if (!useExisting || !lodgeOfStay) return setReports(null);
    let cancelled = false;
    void supabase.rpc("recent_reports", { p_lodge: lodgeOfStay }).then(({ data }) => {
      if (!cancelled) setReports((data ?? []) as { id: string; report_code: string; body: string }[]);
    });
    return () => { cancelled = true; };
  }, [useExisting, lodgeOfStay]);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const { data: id, error: err } = await supabase.rpc("record_warning", {
      p_stay: stayId, p_type: type, p_note: note, ...(useExisting && existingId ? { p_report: existingId } : {}),
    });
    if (err) { setBusy(false); return setError(t(errorKey(err))); }
    const { data: info } = await supabase.rpc("warning_report", { p_warning: id });
    setBusy(false);
    const r = info as { report_code?: string; needs_confirmation?: boolean } | null;
    if (!r?.report_code) return onDone();
    setRecorded({ id: String(id), code: r.report_code, needs: !!r.needs_confirmation, summary: `${stay ? residentName(stay) : ""} · ${t(WARNING_LABEL[type])}` });
  }

  if (recorded) {
    return (
      <ReportCodeDialog
        title={t("report.warningRecorded")}
        code={recorded.code}
        summary={recorded.summary}
        retype={recorded.needs}
        onConfirm={async (typed) => {
          const { error: e } = await supabase.rpc("confirm_warning_code", { p_warning: recorded.id, p_code: typed });
          return e ? t(errorKey(e)) : null;
        }}
        onClose={onDone}
      />
    );
  }

  return (
    <Dialog
      title={t("warnings.record")}
      onClose={onClose}
      footer={
        <>
          <DialogCancel>{t("app.cancel")}</DialogCancel>
          <button type="submit" form="warning-form" className={type === "final_warning" ? "danger" : "primary"} disabled={busy || !stayId || (useExisting && !existingId)}>
            {t("warnings.record")}
          </button>
        </>
      }
    >
      <form id="warning-form" className="form" onSubmit={submit}>
        <label>
          {t("sheet.resident")}
          <select required value={stayId} onChange={(e) => setStayId(e.target.value)} autoFocus={!initialStay}>
            <option value="" />
            {residents.filter((b) => b.stay_id).map((b) => (
              <option key={b.stay_id!} value={b.stay_id!}>
                {roomLabel(t, b.room_kind, b.room_code)} · {b.bed_number} — {residentName(b)}
              </option>
            ))}
          </select>
        </label>
        <div className="field">
          <span>{t("warnings.type")}</span>
          <Tabs
            label={t("warnings.type")}
            value={type}
            onChange={(v) => setType(v as WarningType)}
            items={(["warning", "final_warning"] as WarningType[]).map((w) => ({ value: w, label: t(WARNING_LABEL[w]) }))}
          />
        </div>
        <label>
          {t("warnings.note")}
          <textarea rows={3} value={note} onChange={(e) => setNote(e.target.value)} />
        </label>
        <label className="inline-check">
          <input type="checkbox" checked={useExisting} onChange={(e) => setUseExisting(e.target.checked)} />
          {t("report.useExisting")}
        </label>
        {useExisting && (
          <label>
            {t("report.chooseReport")}
            <select value={existingId} onChange={(e) => setExistingId(e.target.value)} disabled={!stayId}>
              <option value="" />
              {(reports ?? []).map((r) => <option key={r.id} value={r.id}>{r.report_code} · {r.body.slice(0, 60)}</option>)}
            </select>
            {reports !== null && reports.length === 0 && <span className="hint">{t("report.noneAvailable")}</span>}
          </label>
        )}
        <p className="hint">{t("warnings.neverExpire")}</p>
        <Notice kind="error">{error}</Notice>
      </form>
    </Dialog>
  );
}
