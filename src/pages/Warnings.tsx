import { LoadFailed } from "@/components/LoadFailed";
import { useCallback, useEffect, useMemo, useState } from "react";
import { FilterBar } from "@/components/FilterBar";
import { matchesText, type FilterDef } from "@/lib/filters";
import { useUrlFilters } from "@/lib/useUrlFilters";
import { Link } from "react-router-dom";
import { useAuth } from "@/auth/AuthProvider";
import { useI18n } from "@/i18n";
import { supabase } from "@/lib/supabase";
import { errorKey } from "@/lib/errors";
import { formatDateTime } from "@/lib/time";
import { residentName, staffName } from "@/lib/types";
import { useLatestRequest } from "@/lib/useLatestRequest";
import { useOccupancy } from "@/lib/useOccupancy";
import { useStaffList } from "@/lib/useStaffList";
import { Dialog, DialogCancel } from "@/components/Dialog";
import { LodgeTabs } from "@/components/LodgeTabs";
import { useLodgeState } from "@/lib/activeLodge";
import { Skeleton } from "@/components/Skeleton";
import { useToast } from "@/components/Toast";
import { WARNING_LABEL, WarningDialog, type WarningType } from "@/components/WarningDialog";
import { ReportCodeDialog } from "@/components/ReportCodeDialog";
import { ReportCodeLink } from "@/components/ReportCodeLink";

type WarningRow = {
  id: string;
  resident_id: string;
  type: WarningType;
  note: string | null;
  issued_by: string;
  issued_at: string;
  active: boolean;
  deactivation_reason: string | null;
  code_confirmed_at: string | null;
  entry: { report_code: string | null } | null;
  residents: { first_name: string; last_name: string } | null;
};

/** Warnings (s.7): Warning e Final Warning; FW ativo vira etiqueta; só a gestão desativa FW. */
export function Warnings() {
  const { t, locale } = useI18n();
  const { canWriteLodge, isManagement } = useAuth();
  const toast = useToast();
  const staffList = useStaffList();
  const [lodgeId, setLodgeId] = useLodgeState();
  const { beds, error: bedsError, reload: reloadBeds } = useOccupancy(lodgeId);
  const [rows, setRows] = useState<WarningRow[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [recording, setRecording] = useState(false);
  const [deactivating, setDeactivating] = useState<WarningRow | null>(null);
  const [reason, setReason] = useState("");
  const [deactivated, setDeactivated] = useState<{ code: string; name: string } | null>(null);
  const [confirming, setConfirming] = useState<WarningRow | null>(null);
  const begin = useLatestRequest();

  const load = useCallback(async () => {
    const isLatest = begin();
    setRows(null);
    setFailed(false);
    const { data, error } = await supabase
      .from("warnings")
      .select("id, resident_id, type, note, issued_by, issued_at, active, deactivation_reason, code_confirmed_at, entry:handover_entries!warnings_handover_entry_id_fkey(report_code), residents(first_name, last_name)")
      .eq("lodge_id", lodgeId)
      .order("issued_at", { ascending: false })
      .limit(200);
    if (!isLatest()) return;
    if (error) return setFailed(true);
    setRows((data ?? []) as unknown as WarningRow[]);
  }, [lodgeId, begin]);

  useEffect(() => {
    void load();
  }, [load]);

  const filterDefs: FilterDef[] = useMemo(() => [
    { key: "q", label: t("filters.search"), type: "search" },
    { key: "type", label: t("filters.type"), type: "select", primary: true, options: (Object.keys(WARNING_LABEL) as WarningType[]).map((k) => ({ value: k, label: t(WARNING_LABEL[k]) })) },
    { key: "status", label: t("filters.status"), type: "select", options: [{ value: "active", label: t("filters.active") }, { value: "inactive", label: t("warnings.inactive") }] },
    ...(isManagement ? [{ key: "by", label: t("filters.issuedBy"), type: "select" as const, options: staffList.map((x) => ({ value: x.id, label: staffName(x) })) }] : []),
    { key: "from", label: t("filters.from"), type: "date" },
    { key: "to", label: t("filters.to"), type: "date" },
  ], [t, staffList, isManagement]);
  const { values: fv, set: setFilters, clear: clearFilters } = useUrlFilters(filterDefs);
  const filtering = Object.keys(fv).length > 0;
  const shown = (rows ?? [])
    .filter((w) => matchesText([w.residents ? residentName(w.residents) : "", w.note], fv.q ?? ""))
    .filter((w) => !fv.type || w.type === fv.type)
    .filter((w) => !fv.status || (fv.status === "active" ? w.active : !w.active))
    .filter((w) => !fv.by || w.issued_by === fv.by)
    .filter((w) => (!fv.from || w.issued_at.slice(0, 10) >= fv.from) && (!fv.to || w.issued_at.slice(0, 10) <= fv.to));

  async function deactivate() {
    if (!deactivating) return;
    const { data, error } = await supabase.rpc("deactivate_final_warning", { p_id: deactivating.id, p_reason: reason });
    if (error) return toast.error(t(errorKey(error)));
    toast.success(t("warnings.deactivated"));
    const code = (data as { report_code?: string } | null)?.report_code;
    if (code) setDeactivated({ code, name: deactivating.residents ? residentName(deactivating.residents) : "" });
    setDeactivating(null);
    setReason("");
    await load();
  }

  const nameOf = (id: string) => staffName(staffList.find((s) => s.id === id)) || "—";

  return (
    <section className="page">
      <header className="page-header">
        <h1>{t("warnings.title")}</h1>
        <LodgeTabs value={lodgeId} onChange={setLodgeId} />
      </header>
      <div className="toolbar">
        {canWriteLodge(lodgeId) && <button className="primary" onClick={() => setRecording(true)}>{t("warnings.record")}</button>}
        <span className="hint">{t("warnings.neverExpire")}</span>
      </div>
      <FilterBar defs={filterDefs} values={fv} onChange={setFilters} onClear={clearFilters} count={filtering && rows ? shown.length : undefined} />

      {bedsError && !failed ? <LoadFailed onRetry={() => reloadBeds()} /> : null}
      {failed ? <LoadFailed onRetry={() => Promise.all([load(), bedsError ? reloadBeds() : null])} /> : rows === null ? (
        <div className="card"><Skeleton rows={5} label={t("app.loading")} /></div>
      ) : shown.length === 0 ? (
        <div className="card empty-state"><p className="muted">{t("warnings.empty")}</p></div>
      ) : (
        <div className="table-scroll"><table className="table warnings-table">
          <thead>
            <tr><th>{t("sheet.resident")}</th><th>{t("warnings.type")}</th><th>{t("warnings.note")}</th><th>{t("warnings.code")}</th><th>{t("warnings.recordedAt")}</th><th /></tr>
          </thead>
          <tbody>
            {shown.map((w) => (
              <tr key={w.id} className={!w.active ? "row-inactive" : ""}>
                <td className="cell-main">
                  <Link to={`/residents/${w.resident_id}`}>{w.residents ? residentName(w.residents) : ""}</Link>
                </td>
                <td data-label={t("warnings.type")}>
                  <span className={`tag${w.type === "final_warning" && w.active ? " tag-danger fw-tag" : ""}`}>{t(WARNING_LABEL[w.type])}</span>
                  {!w.active && ` ${t("warnings.inactive")}`}
                </td>
                <td data-label={t("warnings.note")}>{w.note}</td>
                <td className="warning-code" data-label={t("warnings.code")}>
                  {w.entry?.report_code ? <ReportCodeLink code={w.entry.report_code} /> : "—"}
                  {w.entry?.report_code && w.code_confirmed_at && <small className="muted">{t("warnings.codeConfirmed")}</small>}
                  {w.entry?.report_code && !w.code_confirmed_at && (
                    canWriteLodge(lodgeId) ? (
                      <button className="small tag tag-warning" onClick={() => setConfirming(w)}>{t("report.unconfirmed")}</button>
                    ) : <span className="tag tag-warning">{t("report.unconfirmed")}</span>
                  )}
                </td>
                <td data-label={t("warnings.recordedAt")}>{formatDateTime(w.issued_at, locale)}<div className="muted small-text">{nameOf(w.issued_by)}</div></td>
                <td>
                  {isManagement && w.type === "final_warning" && w.active && (
                    <button className="small" onClick={() => setDeactivating(w)}>{t("warnings.deactivate")}</button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table></div>
      )}

      {recording && (
        <WarningDialog
          residents={beds}
          onClose={() => setRecording(false)}
          onDone={() => {
            setRecording(false);
            toast.success(t("warnings.recorded"));
            void load();
          }}
        />
      )}
      {deactivating && (
        <Dialog
          title={t("warnings.deactivate")}
          onClose={() => setDeactivating(null)}
          footer={
            <>
              <DialogCancel>{t("report.deactivateNo")}</DialogCancel>
              <button className="danger" disabled={!reason.trim()} onClick={() => void deactivate()}>{t("report.deactivateYes")}</button>
            </>
          }
        >
          <p>{deactivating.residents ? residentName(deactivating.residents) : ""}</p>
          {deactivating.entry?.report_code && (
            <p>{t("report.recordedIn")} <ReportCodeLink code={deactivating.entry.report_code} /></p>
          )}
          <p><strong>{t("report.deactivateAsk")}</strong></p>
          <label className="form">
            {t("warnings.deactivateReason")}
            <textarea rows={2} value={reason} onChange={(e) => setReason(e.target.value)} autoFocus />
          </label>
        </Dialog>
      )}
      {deactivated && (
        <ReportCodeDialog
          title={t("report.fwDeactivated")}
          code={deactivated.code}
          summary={deactivated.name}
          onClose={() => setDeactivated(null)}
        />
      )}
      {confirming?.entry?.report_code && (
        <ReportCodeDialog
          title={t("report.unconfirmed")}
          code={confirming.entry.report_code}
          summary={confirming.residents ? residentName(confirming.residents) : ""}
          retype
          onConfirm={async (typed) => {
            const { error } = await supabase.rpc("confirm_warning_code", { p_warning: confirming.id, p_code: typed });
            return error ? t(errorKey(error)) : null;
          }}
          onClose={() => { setConfirming(null); void load(); }}
        />
      )}
    </section>
  );
}
