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
import { LodgeTabs } from "@/components/LodgeTabs";
import { useLodgeState } from "@/lib/activeLodge";
import { ReasonDialog } from "@/components/ReasonDialog";
import { RowMenu } from "@/components/residents/RowMenu";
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

/** Warnings (s.7): Warning e Final Warning; FW ativo vira etiqueta; só a gestão edita, cancela, reativa e exclui. */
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
  const [editing, setEditing] = useState<WarningRow | null>(null);
  const [ending, setEnding] = useState<{ warning: WarningRow; how: "cancel" | "delete" } | null>(null);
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

  async function reactivate(w: WarningRow) {
    const { error } = await supabase.rpc("reactivate_warning", { p_id: w.id });
    if (error) return toast.error(t(errorKey(error)));
    toast.success(t("warnings.reactivated"));
    await load();
  }
  async function end(reason: string) {
    if (!ending) return null;
    const { warning, how } = ending;
    const { data, error } = await supabase.rpc(`${how}_warning`, { p_id: warning.id, p_reason: reason });
    if (error) return t(errorKey(error));
    toast.success(t(how === "cancel" ? "warnings.cancelled" : "warnings.deleted"));
    // Cancelar um Final Warning gera um report: o código aparece aqui.
    const code = (data as { report_code?: string } | null)?.report_code;
    setEnding(null);
    if (code) setDeactivated({ code, name: person(warning) });
    void load();
    return null;
  }
  const person = (w: WarningRow) => (w.residents ? residentName(w.residents) : "");
  const menu = (w: WarningRow) => [
    { key: "edit", label: t("app.edit"), onSelect: () => setEditing(w) },
    w.active
      ? { key: "cancel", label: t("warnings.cancel"), onSelect: () => setEnding({ warning: w, how: "cancel" }) }
      : { key: "reactivate", label: t("warnings.reactivate"), onSelect: () => void reactivate(w) },
    { key: "delete", label: t("app.delete"), danger: true, onSelect: () => setEnding({ warning: w, how: "delete" }) },
  ];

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
        <div className="table-scroll"><table className="table row-actions-table warnings-table">
          <thead>
            <tr><th>{t("sheet.resident")}</th><th>{t("warnings.type")}</th><th>{t("warnings.note")}</th><th>{t("warnings.code")}</th><th>{t("warnings.recordedAt")}</th>{isManagement && <th><span className="sr-only">{t("app.actions")}</span></th>}</tr>
          </thead>
          <tbody>
            {shown.map((w) => (
              <tr key={w.id} className={!w.active ? "row-inactive" : ""}>
                <td className="cell-main">
                  <Link to={`/residents/${w.resident_id}`}>{w.residents ? residentName(w.residents) : ""}</Link>
                </td>
                <td data-label={t("warnings.type")}>
                  <span className={`tag${w.type === "final_warning" && w.active ? " tag-danger fw-tag" : ""}`}>{t(WARNING_LABEL[w.type])}</span>
                  {!w.active && <span className="tag">{t("warnings.inactive")}</span>}
                </td>
                <td data-label={t("warnings.note")}>
                  {w.note || (w.active ? "—" : "")}
                  {!w.active && w.deactivation_reason && <div className="muted small-text">{w.deactivation_reason}</div>}
                </td>
                <td className="warning-code" data-label={t("warnings.code")}>
                  {w.entry?.report_code ? <ReportCodeLink code={w.entry.report_code} /> : "—"}
                  {w.entry?.report_code && w.code_confirmed_at && <span className="tag tag-ok">{t("warnings.codeConfirmed")}</span>}
                  {w.entry?.report_code && !w.code_confirmed_at && w.active && (
                    canWriteLodge(lodgeId)
                      ? <button className="small" onClick={() => setConfirming(w)}>{t("warnings.confirmCode")}</button>
                      : <span className="tag tag-warning">{t("report.unconfirmed")}</span>
                  )}
                </td>
                <td data-label={t("warnings.recordedAt")}>{formatDateTime(w.issued_at, locale)}<div className="muted small-text">{nameOf(w.issued_by)}</div></td>
                {isManagement && (
                  <td className="row-actions"><RowMenu label={t("residents.moreFor", { name: person(w) })} items={menu(w)} /></td>
                )}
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
      {editing && (
        <WarningDialog
          residents={[]}
          editing={{ id: editing.id, type: editing.type, note: editing.note, issued_at: editing.issued_at, name: person(editing) }}
          onClose={() => setEditing(null)}
          onDone={() => {
            setEditing(null);
            toast.success(t("warnings.updated"));
            void load();
          }}
        />
      )}
      {ending && (
        <ReasonDialog
          title={t(`warnings.${ending.how}`)}
          action={t(`warnings.${ending.how}`)}
          danger={ending.how === "delete"}
          body={
            <>
              <p><strong>{person(ending.warning)}</strong> · {t(WARNING_LABEL[ending.warning.type])}</p>
              <p>{t(ending.how === "delete" ? "warnings.deleteBody" : ending.warning.type === "final_warning" ? "warnings.cancelFinalBody" : "warnings.cancelBody")}</p>
            </>
          }
          onClose={() => setEnding(null)}
          onConfirm={end}
        />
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
