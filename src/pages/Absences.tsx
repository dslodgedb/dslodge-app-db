import { LoadFailed } from "@/components/LoadFailed";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { useAuth } from "@/auth/AuthProvider";
import { useI18n } from "@/i18n";
import { supabase } from "@/lib/supabase";
import { useLatestRequest } from "@/lib/useLatestRequest";
import { errorKey } from "@/lib/errors";
import { formatNamedDate, formatTime } from "@/lib/time";
import { residentName } from "@/lib/types";
import { useOccupancy } from "@/lib/useOccupancy";
import { DateTimeInput } from "@/components/DateTimeInput";
import { Dialog, DialogCancel } from "@/components/Dialog";
import { LodgeTabs } from "@/components/LodgeTabs";
import { useLodgeState } from "@/lib/activeLodge";
import { Notice } from "@/components/Notice";
import { ReasonDialog } from "@/components/ReasonDialog";
import { RowMenu } from "@/components/residents/RowMenu";
import { Tabs } from "@/components/Tabs";
import { Skeleton } from "@/components/Skeleton";
import { useToast } from "@/components/Toast";

type AbsenceRow = {
  id: string;
  stay_id: string;
  resident_id: string;
  starts_at: string;
  expected_return_at: string;
  ended_at: string | null;
  notes: string | null;
  cancelled_at: string | null;
  cancel_reason: string | null;
  residents: { first_name: string; last_name: string } | null;
};

export function absenceState(a: Pick<AbsenceRow, "ended_at" | "expected_return_at">, now: Date): "active" | "overdue" | "ended" {
  if (a.ended_at) return "ended";
  return new Date(a.expected_return_at).getTime() < now.getTime() ? "overdue" : "active";
}

/** Ausências comunicadas (s.5): protegem a cama e impedem No Show; retorno vencido é pendência. */
export function Absences() {
  const { t, locale } = useI18n();
  const { canWriteLodge, isManagement, serverOffsetMs } = useAuth();
  const [lodgeId, setLodgeId] = useLodgeState();
  const { beds, error: bedsError, reload: reloadBeds } = useOccupancy(lodgeId);
  const [rows, setRows] = useState<AbsenceRow[]>([]);
  const [registering, setRegistering] = useState(false);
  const [returning, setReturning] = useState<AbsenceRow | null>(null);
  const [tab, setTab] = useState<"current" | "past">("current");
  const [editing, setEditing] = useState<AbsenceRow | null>(null);
  const [ending, setEnding] = useState<{ absence: AbsenceRow; how: "cancel" | "delete" } | null>(null);
  const [failed, setFailed] = useState(false);
  const toast = useToast();
  const [loading, setLoading] = useState(true);
  const now = new Date(Date.now() + serverOffsetMs);
  const canWrite = canWriteLodge(lodgeId);

  const begin = useLatestRequest();
  const load = useCallback(async () => {
    const isLatest = begin();
    const { data, error: e } = await supabase
      .from("absences")
      .select("id, stay_id, resident_id, starts_at, expected_return_at, ended_at, notes, cancelled_at, cancel_reason, residents(first_name, last_name), stays!inner(lodge_id)")
      .eq("stays.lodge_id", lodgeId)
      .order("ended_at", { ascending: false, nullsFirst: true })
      .order("expected_return_at")
      .limit(200);
    if (!isLatest()) return;
    setLoading(false);
    setFailed(!!e);
    if (e) return;
    setRows((data ?? []) as unknown as AbsenceRow[]);
  }, [lodgeId, begin]);

  useEffect(() => {
    void load();
  }, [load]);

  const when = (at: string) => `${formatNamedDate(at)} ${formatTime(at, locale)}`;
  const roomOf = (stayId: string) => {
    const b = beds.find((x) => x.stay_id === stayId);
    return b ? b.bed_label : "";
  };

  const nameOf = (a: AbsenceRow) => (a.residents ? residentName(a.residents) : "");
  const shown = rows.filter((a) => (tab === "past") === !!a.ended_at);
  const menu = (a: AbsenceRow) => [
    ...(canWrite && !a.cancelled_at ? [{ key: "edit", label: t("app.edit"), onSelect: () => setEditing(a) }] : []),
    ...(canWrite && !a.ended_at ? [{ key: "cancel", label: t("absences.cancel"), onSelect: () => setEnding({ absence: a, how: "cancel" }) }] : []),
    ...(isManagement ? [{ key: "delete", label: t("app.delete"), danger: true, onSelect: () => setEnding({ absence: a, how: "delete" }) }] : []),
  ];

  return (
    <section className="page">
      <header className="page-header">
        <h1>{t("absences.title")}</h1>
        <LodgeTabs value={lodgeId} onChange={setLodgeId} />
      </header>
      <p className="hint">{t("absences.protectsBed")}</p>
      <div className="toolbar">
        <Tabs size="sm" label={t("absences.title")} value={tab} onChange={(v) => setTab(v as "current" | "past")}
          items={[{ value: "current", label: t("absences.currentTab") }, { value: "past", label: t("absences.pastTab") }]} />
        {canWrite && <button className="primary" onClick={() => setRegistering(true)}>{t("absences.register")}</button>}
      </div>

      {bedsError && !failed ? <LoadFailed onRetry={() => reloadBeds()} /> : null}
      {failed ? <LoadFailed onRetry={() => Promise.all([load(), bedsError ? reloadBeds() : null])} /> : loading ? <div className="card"><Skeleton rows={5} label={t("app.loading")} /></div> : shown.length === 0 ? (
      <div className="card empty-state"><p className="muted">{t("absences.empty")}</p></div>
      ) : (
      <div className="table-scroll"><table className="table row-actions-table absences-table">
        <thead>
          <tr>
            <th>{t("sheet.resident")}</th>
            <th>{t("sheet.room")}</th>
            <th className="when">{t("absences.startsAt")}</th>
            <th className="when">{t("absences.expectedReturn")}</th>
            <th>{t("residents.filterStatus")}</th>
            <th><span className="sr-only">{t("app.actions")}</span></th>
          </tr>
        </thead>
        <tbody>
          {shown.map((a) => {
            const state = absenceState(a, now);
            const items = menu(a);
            return (
              <tr key={a.id} className={state === "ended" ? "row-inactive" : ""}>
                <td className="cell-main">
                  <Link to={`/residents/${a.resident_id}`}>{a.residents ? residentName(a.residents) : ""}</Link>
                  {a.notes && <div className="muted small-text">{a.notes}</div>}
                </td>
                <td className="room-cell" data-label={t("sheet.room")}>{roomOf(a.stay_id)}</td>
                <td className="when" data-label={t("absences.startsAt")}>{when(a.starts_at)}</td>
                <td className="when" data-label={t("absences.expectedReturn")}>{when(a.expected_return_at)}</td>
                <td data-label={t("residents.filterStatus")}>
                  {a.cancelled_at ? (
                    <>
                      <span className="tag">{t("absences.cancelled")}</span>
                      {a.cancel_reason && <div className="muted small-text">{a.cancel_reason}</div>}
                    </>
                  ) : state === "overdue" ? (
                    <span className="tag tag-danger">{t("absences.overdue")}</span>
                  ) : state === "active" ? (
                    t("absences.active")
                  ) : (
                    `${t("absences.returned")} ${when(a.ended_at!)}`
                  )}
                </td>
                <td className="row-actions">
                  {state !== "ended" && canWrite && (
                    <button className="small" onClick={() => setReturning(a)}>{t("absences.recordReturn")}</button>
                  )}
                  {items.length > 0 && <RowMenu label={t("residents.moreFor", { name: nameOf(a) })} items={items} />}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table></div>
      )}

      {registering && (
        <RegisterAbsence
          stays={beds.filter((b) => b.stay_id && b.stay_status === "active")}
          onClose={() => setRegistering(false)}
          onDone={() => {
            setRegistering(false);
            toast.success(t("absences.saved"));
            void load();
          }}
        />
      )}
      {returning && (
        <RecordReturn
          absence={returning}
          onClose={() => setReturning(null)}
          onDone={() => {
            setReturning(null);
            toast.success(t("residents.saved"));
            void load();
          }}
        />
      )}
      {editing && (
        <EditAbsence
          absence={editing}
          onClose={() => setEditing(null)}
          onDone={() => {
            setEditing(null);
            toast.success(t("absences.updated"));
            void load();
          }}
        />
      )}
      {ending && (
        <ReasonDialog
          key={ending.how}
          title={t(`absences.${ending.how}`)}
          action={t(`absences.${ending.how}`)}
          danger={ending.how === "delete"}
          body={<><p><strong>{nameOf(ending.absence)}</strong></p><p>{t(ending.how === "cancel" ? "absences.cancelBody" : "app.deleteBody")}</p></>}
          onClose={() => setEnding(null)}
          onConfirm={async (reason) => {
            const { error } = await supabase.rpc(`${ending.how}_absence`, { p_id: ending.absence.id, p_reason: reason });
            if (error) return t(errorKey(error));
            toast.success(t(ending.how === "cancel" ? "absences.cancelledOk" : "absences.deleted"));
            setEnding(null);
            void load();
            return null;
          }}
        />
      )}
    </section>
  );
}

function EditAbsence({ absence, onClose, onDone }: { absence: AbsenceRow; onClose: () => void; onDone: () => void }) {
  const { t } = useI18n();
  const [startsAt, setStartsAt] = useState<Date | null>(new Date(absence.starts_at));
  const [expected, setExpected] = useState<Date | null>(new Date(absence.expected_return_at));
  const [returned, setReturned] = useState<Date | null>(absence.ended_at ? new Date(absence.ended_at) : null);
  const [notes, setNotes] = useState(absence.notes ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!startsAt || !expected) return;
    setBusy(true);
    const { error: err } = await supabase.rpc("update_absence", {
      p_id: absence.id, p_starts_at: startsAt.toISOString(), p_expected_return_at: expected.toISOString(), p_returned_at: returned ? returned.toISOString() : null, p_notes: notes,
    });
    setBusy(false);
    if (err) return setError(t(errorKey(err)));
    onDone();
  }

  return (
    <Dialog
      title={t("absences.editTitle")}
      onClose={onClose}
      footer={
        <>
          <DialogCancel>{t("app.cancel")}</DialogCancel>
          <button type="submit" form="absence-edit" className="primary" disabled={busy || !startsAt || !expected}>{t("app.save")}</button>
        </>
      }
    >
      <form id="absence-edit" className="form" onSubmit={submit}>
        <p><strong>{absence.residents ? residentName(absence.residents) : ""}</strong></p>
        <label>{t("absences.startsAt")}<DateTimeInput required value={startsAt} onChange={setStartsAt} /></label>
        <label>{t("absences.expectedReturn")}<DateTimeInput required value={expected} onChange={setExpected} /></label>
        {absence.ended_at && (
          <>
            <label>{t("absences.returnedAt")}<DateTimeInput value={returned} onChange={setReturned} /></label>
            <p className="hint">{t("absences.emptyReopens")}</p>
          </>
        )}
        <label>{t("absences.notes")} <small>({t("app.optional")})</small><textarea rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} /></label>
        <Notice kind="error">{error}</Notice>
      </form>
    </Dialog>
  );
}

function RegisterAbsence({
  stays,
  onClose,
  onDone,
}: {
  stays: ReturnType<typeof useOccupancy>["beds"];
  onClose: () => void;
  onDone: () => void;
}) {
  const { t } = useI18n();
  const [stayId, setStayId] = useState("");
  const [startsAt, setStartsAt] = useState<Date | null>(new Date());
  const [expected, setExpected] = useState<Date | null>(null);
  const [notes, setNotes] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!stayId || !startsAt || !expected) return;
    setBusy(true);
    const { error: err } = await supabase.rpc("register_absence", {
      p_stay: stayId,
      p_starts_at: startsAt.toISOString(),
      p_expected_return_at: expected.toISOString(),
      p_notes: notes,
    });
    setBusy(false);
    if (err) return setError(t(errorKey(err)));
    onDone();
  }

  return (
    <Dialog
      title={t("absences.register")}
      onClose={onClose}
      footer={
        <>
          <DialogCancel>{t("app.cancel")}</DialogCancel>
          <button type="submit" form="absence-form" className="primary" disabled={busy || !stayId || !startsAt || !expected}>
            {t("app.save")}
          </button>
        </>
      }
    >
      <form id="absence-form" className="form" onSubmit={submit}>
        <label>
          {t("sheet.resident")}
          <select required value={stayId} onChange={(e) => setStayId(e.target.value)} autoFocus>
            <option value="" />
            {stays.map((b) => (
              <option key={b.stay_id!} value={b.stay_id!}>
                {b.bed_label} — {residentName(b)}
              </option>
            ))}
          </select>
        </label>
        <label>
          {t("absences.startsAt")}
          <DateTimeInput required value={startsAt} onChange={setStartsAt} />
        </label>
        <label>
          {t("absences.expectedReturn")}
          <DateTimeInput required value={expected} onChange={setExpected} />
        </label>
        <label>
          {t("absences.notes")} <small>({t("app.optional")})</small>
          <textarea rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} />
        </label>
        <Notice kind="error">{error}</Notice>
      </form>
    </Dialog>
  );
}

function RecordReturn({ absence, onClose, onDone }: { absence: AbsenceRow; onClose: () => void; onDone: () => void }) {
  const { t } = useI18n();
  const [at, setAt] = useState<Date | null>(new Date());
  const [error, setError] = useState<string | null>(null);

  async function submit() {
    const { error: err } = await supabase.rpc("end_absence", { p_absence: absence.id, p_returned_at: at ? at.toISOString() : null });
    if (err) return setError(t(errorKey(err)));
    onDone();
  }

  return (
    <Dialog
      title={t("absences.recordReturn")}
      onClose={onClose}
      footer={
        <>
          <DialogCancel>{t("app.cancel")}</DialogCancel>
          <button className="primary" onClick={() => void submit()}>{t("app.save")}</button>
        </>
      }
    >
      <p>{absence.residents ? residentName(absence.residents) : ""}</p>
      <label className="form">
        {t("absences.returnedAt")}
        <DateTimeInput required value={at} onChange={setAt} />
      </label>
      <Notice kind="error">{error}</Notice>
    </Dialog>
  );
}
