import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import { Link, useLocation, useParams, useSearchParams } from "react-router-dom";
import { useAuth } from "@/auth/AuthProvider";
import { useI18n } from "@/i18n";
import { supabase } from "@/lib/supabase";
import { errorKey } from "@/lib/errors";
import { groupStays } from "@/lib/stayHistory";
import { FreeBedSelect } from "@/components/AdmitDialog";
import { DateTimeField } from "@/components/DateTimeField";
import { Dialog, DialogCancel } from "@/components/Dialog";
import { BlacklistAlert } from "@/components/BlacklistAlert";
import { CancelBedDialog } from "@/components/CancelBedDialog";
import { Notice } from "@/components/Notice";
import { ReportCodeDialog } from "@/components/ReportCodeDialog";
import { WarningDialog } from "@/components/WarningDialog";
import { HandoverTab } from "@/components/profile/HandoverTab";
import { LinenTab, type LinenWeek } from "@/components/profile/LinenTab";
import { OverviewTab } from "@/components/profile/OverviewTab";
import { ProfileHeader } from "@/components/profile/ProfileHeader";
import { StaysTab } from "@/components/profile/StaysTab";
import { TimelineTab } from "@/components/profile/TimelineTab";
import { WarningsTab } from "@/components/profile/WarningsTab";
import type { Loaded, ProfileEntry, ProfileWarning, Resident, Stay } from "@/components/profile/types";
import { ReadmitDialog } from "@/components/residents/ReadmitDialog";
import { useResidentBlacklist } from "@/lib/blacklist";
import { useLatestRequest } from "@/lib/useLatestRequest";
import { useOccupancy } from "@/lib/useOccupancy";
import { useSubmit } from "@/lib/useSubmit";
import { Skeleton } from "@/components/Skeleton";
import { Tabs } from "@/components/Tabs";
import { useToast } from "@/components/Toast";
import { exportRows } from "@/lib/residentExport";
import { toCsv } from "@/lib/csv";
import { DateInput } from "@/components/DateInput";

type Action = "edit" | "decideOut" | "transfer" | "readmit" | "warning" | null;
const TABS = ["overview", "timeline", "warnings", "handover", "linen", "stays"] as const;
type Tab = (typeof TABS)[number];
const TAB_LABEL = { overview: "profile.overview", timeline: "profile.timeline", warnings: "warnings.title", handover: "handover.title", linen: "profile.linen", stays: "residents.stays" } as const;
const PAGE = 50;

/** Handover do residente, do mais recente ao mais antigo, em páginas. */
function useResidentHandover(id: string) {
  const [state, setState] = useState<{ list: ProfileEntry[] | undefined; hasMore: boolean; busy: boolean; failed: boolean }>({ list: undefined, hasMore: false, busy: false, failed: false });
  const begin = useLatestRequest();
  const fetchPage = useCallback(async (after?: ProfileEntry[]) => {
    const isLatest = begin();
    const last = after?.[after.length - 1];
    setState((s) => ({ ...s, busy: true, failed: false }));
    const { data, error } = await supabase.rpc("resident_handover", { p_resident: id, p_lodge: null, p_before: last?.occurred_at ?? null, p_before_id: last?.id ?? null, p_limit: PAGE });
    if (!isLatest()) return;
    if (error) return setState((s) => ({ ...s, busy: false, failed: true }));
    const page = (data ?? []) as ProfileEntry[];
    setState({ list: [...(after ?? []), ...page], hasMore: page.length === PAGE, busy: false, failed: false });
  }, [id, begin]);
  const reload = useCallback(() => fetchPage(), [fetchPage]);
  return { ...state, reload, load: () => void fetchPage(state.list) };
}

export function ResidentProfile() {
  const { id = "" } = useParams();
  // Outro residente é outra tela: nada do anterior aparece enquanto carrega.
  return <Profile key={id} id={id} />;
}

function Profile({ id }: { id: string }) {
  const { t } = useI18n();
  const { lodges, canWriteLodge, isManagement, post } = useAuth();
  const location = useLocation();
  const [params, setParams] = useSearchParams();
  const asked = params.get("tab") ?? location.hash.slice(1);
  const tab: Tab = TABS.find((x) => x === asked) ?? "overview";
  const setTab = (next: string) => setParams({ tab: next }, { replace: true, state: location.state });

  const [resident, setResident] = useState<Resident | null>(null);
  const [stays, setStays] = useState<Stay[]>([]);
  const [error, setError] = useState<string | null>(null);
  const toast = useToast();
  const [action, setAction] = useState<Action>(null);
  const [warnings, setWarnings] = useState<Loaded<ProfileWarning>>(undefined);
  const [linen, setLinen] = useState<Loaded<LinenWeek>>(undefined);
  const handover = useResidentHandover(id);
  const { beds: residentBeds } = useOccupancy();
  const [blacklistKey, setBlacklistKey] = useState(0);
  const blacklist = useResidentBlacklist(id, blacklistKey);

  const loadWarnings = useCallback(async () => {
    const { data, error: err } = await supabase.from("warnings").select("id, type, note, issued_at, active, stay_id, handover_entry_id").eq("resident_id", id).order("issued_at", { ascending: false });
    setWarnings(err ? null : ((data ?? []) as ProfileWarning[]));
  }, [id]);
  const loadLinen = useCallback(async () => {
    const { data, error: err } = await supabase.rpc("linen_for_resident", { p_resident: id });
    setLinen(err ? null : ((data ?? []) as LinenWeek[]));
  }, [id]);
  const reloadHandover = handover.reload;
  // A abertura do perfil passa sempre por open_resident_profile, que registra a leitura (B19).
  const load = useCallback(async () => {
    const { data, error: rpcError } = await supabase.rpc("open_resident_profile", { p_resident: id });
    if (rpcError) return setError(t(errorKey(rpcError)));
    const profile = data as { resident: Resident; stays: Stay[] };
    setResident(profile.resident);
    setStays(profile.stays);
    await Promise.all([loadWarnings(), loadLinen(), reloadHandover()]);
  }, [id, t, loadWarnings, loadLinen, reloadHandover]);

  useEffect(() => {
    void load();
  }, [load]);

  const episodes = useMemo(() => groupStays(stays), [stays]);
  const current = episodes.find((e) => e.current) ?? null;
  const open = current?.beds[0] ?? null;
  const fwActive = !!current && !!warnings?.some((w) => w.type === "final_warning" && w.active && current.beds.some((b) => b.id === w.stay_id));
  // Da pessoa, não da estadia: Final Warning ativo de estadia anterior ou dado na outra casa.
  const fwOnRecord = !!warnings?.some((w) => w.type === "final_warning" && w.active) || !!residentBeds.find((b) => open && b.stay_id === open.id)?.final_warning;
  const lodgeName = (lodgeId: string) => lodges.find((l) => l.id === lodgeId)?.name ?? t("profile.otherHouse");
  const shortName = (lodgeId: string) => lodges.find((l) => l.id === lodgeId)?.short_name ?? t("profile.otherHouse");
  const canWriteHere = !!open && canWriteLodge(open.lodge_id);
  const canEdit = isManagement || !!post;
  // Readmitir é aberto às contas de casa: quem escreve numa casa pode admitir nela.
  const canReadmit = !open && lodges.some((l) => canWriteLodge(l.id));

  const [report, setReport] = useState<{ title: string; code: string; summary?: string } | null>(null);
  async function reportDone(title: string, data: unknown) {
    setBlacklistKey((k) => k + 1);
    await done(t("residents.saved"));
    const code = (data as { report_code?: string } | null)?.report_code;
    if (code) setReport({ title, code, summary: `${resident?.first_name ?? ""} ${resident?.last_name ?? ""}`.trim() });
  }
  async function exportData() {
    const { data, error: err } = await supabase.rpc("export_resident_data", { p_resident: id });
    if (err || !data) return toast.error(t(errorKey(err)));
    const url = URL.createObjectURL(new Blob([toCsv(exportRows(data as Record<string, unknown>), { bom: true })], { type: "text/csv;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = "personal-data.csv";
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    toast.success(t("legal.exported"));
  }
  async function done(message: string) {
    setAction(null);
    toast.success(message);
    setError(null);
    await load();
  }

  if (!resident) {
    return (
      <section className="page">
        <Notice kind="error">{error}</Notice>
        {error && <Link to="/residents" className="muted">← {t("residents.title")}</Link>}
        {!error && <div className="card"><Skeleton rows={6} label={t("app.loading")} /></div>}
      </section>
    );
  }

  const record = canWriteHere ? () => setAction("warning") : undefined;
  const edit = canEdit ? () => setAction("edit") : undefined;
  const timeline = { handover, warnings, episodes, onRetryWarnings: () => void loadWarnings() };
  return (
    <section className="page profile">
      <ProfileHeader
        resident={resident}
        open={open}
        episode={current ?? episodes[0] ?? null}
        houseName={shortName}
        finalWarning={fwActive}
        finalOnRecord={fwOnRecord}
        fromFormer={(location.state as { from?: string } | null)?.from === "former"}
        checkInSheetTo={canWriteHere ? `/residents/${id}/check-in-sheet` : undefined}
        onChangeBed={canWriteHere ? () => setAction("transfer") : undefined}
        onReadmit={canReadmit ? () => setAction("readmit") : undefined}
        menu={[
          ...(record ? [{ key: "warning", label: t("warnings.record"), onSelect: record }] : []),
          ...(edit ? [{ key: "edit", label: t("residents.editDetails"), onSelect: edit }] : []),
          ...(canWriteHere ? [{ key: "cancel", label: t("residents.decideOut"), danger: true, onSelect: () => setAction("decideOut") }] : []),
        ]}
      />
      <BlacklistAlert rows={blacklist} />
      <Notice kind="error">{error}</Notice>

      <Tabs variant="underline" label={t("profile.tabs")} value={tab} onChange={setTab} items={TABS.map((x) => ({ value: x, label: t(TAB_LABEL[x]) }))} />

      <div role="tabpanel" aria-label={t(TAB_LABEL[tab])} className={`profile-panel is-${tab}`}>
        {tab === "overview" && (
          <OverviewTab
            resident={resident}
            stay={current ?? episodes[0] ?? null}
            houseName={lodgeName}
            recent={<TimelineTab {...timeline} recent={5} />}
            onTimeline={() => setTab("timeline")}
            onEdit={edit}
            onExport={isManagement ? () => void exportData() : undefined}
          />
        )}
        {tab === "timeline" && <TimelineTab {...timeline} />}
        {tab === "warnings" && <WarningsTab warnings={warnings} current={current} onRetry={() => loadWarnings()} onRecord={record} />}
        {tab === "handover" && <HandoverTab handover={handover} episodes={episodes} houseName={shortName} />}
        {tab === "linen" && <LinenTab linen={linen} onRetry={() => loadLinen()} />}
        {tab === "stays" && <StaysTab episodes={episodes} houseName={lodgeName} />}
      </div>

      {action === "warning" && open && (
        <WarningDialog
          residents={residentBeds.filter((b) => b.stay_id === open.id)}
          initialStay={open.id}
          onClose={() => setAction(null)}
          onDone={() => void done(t("warnings.recorded"))}
        />
      )}
      {action === "edit" && <EditResident resident={resident} onClose={() => setAction(null)} onDone={() => void done(t("residents.saved"))} />}
      {action === "decideOut" && open && <CancelBedDialog stayId={open.id} onClose={() => setAction(null)} onDone={(d) => void reportDone((d as { blacklisted?: boolean } | null)?.blacklisted ? t("report.blacklisted") : t("report.cancelled"), d)} />}
      {report && <ReportCodeDialog title={report.title} code={report.code} summary={report.summary} onClose={() => setReport(null)} />}
      {action === "readmit" && !open && <ReadmitDialog resident={resident} lastExit={episodes[0]?.endedAt ?? null} onClose={() => setAction(null)} onDone={() => void done(t("residents.readmitted"))} />}
      {action === "transfer" && open && <Transfer stay={open} onClose={() => setAction(null)} onDone={() => void done(t("residents.saved"))} />}
    </section>
  );
}

function EditResident({ resident, onClose, onDone }: { resident: Resident; onClose: () => void; onDone: () => void }) {
  const { t } = useI18n();
  const [form, setForm] = useState({
    first_name: resident.first_name,
    last_name: resident.last_name,
    date_of_birth: resident.date_of_birth ?? "",
    pass_id: resident.pass_id ?? "",
    notes: resident.notes ?? "",
  });
  const { busy, error, run } = useSubmit(onDone);

  function submit(e: FormEvent) {
    e.preventDefault();
    void run(() =>
      supabase
        .from("residents")
        .update({
          first_name: form.first_name.trim(),
          last_name: form.last_name.trim(),
          date_of_birth: form.date_of_birth || null,
          pass_id: form.pass_id.trim() || null,
          notes: form.notes.trim() || null,
          version: resident.version,
        })
        .eq("id", resident.id),
    );
  }

  const set = (key: keyof typeof form) => (e: { target: { value: string } }) => setForm({ ...form, [key]: e.target.value });

  return (
    <Dialog
      title={t("residents.editDetails")}
      onClose={onClose}
      footer={
        <>
          <DialogCancel>{t("app.cancel")}</DialogCancel>
          <button type="submit" form="edit-resident" className="primary" disabled={busy}>{t("app.save")}</button>
        </>
      }
    >
      <form id="edit-resident" className="form" onSubmit={submit}>
        <div className="form-grid">
          <label>{t("residents.firstName")}<input required value={form.first_name} onChange={set("first_name")} /></label>
          <label>{t("residents.lastName")}<input value={form.last_name} onChange={set("last_name")} /></label>
          <label>{t("residents.dateOfBirth")}<DateInput value={form.date_of_birth} onChange={(date_of_birth) => setForm({ ...form, date_of_birth })} /></label>
          <label>{t("residents.passId")}<input value={form.pass_id} onChange={set("pass_id")} /></label>
        </div>
        <label>{t("residents.notes")}<textarea rows={3} value={form.notes} onChange={set("notes")} /></label>
        <Notice kind="error">{error}</Notice>
      </form>
    </Dialog>
  );
}

function Transfer({ stay, onClose, onDone }: { stay: Stay; onClose: () => void; onDone: () => void }) {
  const { t } = useI18n();
  const [bedId, setBedId] = useState("");
  const [bedsLoading, setBedsLoading] = useState(true);
  const [at, setAt] = useState<Date | null>(null);
  const { busy, error, run } = useSubmit(onDone);
  // Só camas da mesma casa: mudar de casa é outra reserva.
  const allow = (lodgeId: string) => lodgeId === stay.lodge_id;
  return (
    <Dialog
      title={t("residents.transferTitle")}
      onClose={onClose}
      footer={
        <>
          <DialogCancel>{t("app.cancel")}</DialogCancel>
          <button className="primary" disabled={busy || bedsLoading || !bedId} onClick={() => void run(() => supabase.rpc("transfer_resident", { p_stay: stay.id, p_new_bed: bedId, p_at: at ? at.toISOString() : null }))}>
            {t("residents.transfer")}
          </button>
        </>
      }
    >
      <label className="form">
        {t("residents.bed")}
        <FreeBedSelect value={bedId} onChange={(b) => setBedId(b)} allowLodge={allow} onLoadingChange={setBedsLoading} />
      </label>
      <p className="hint">{t("residents.otherHouseHint")}</p>
      <DateTimeField label="residents.transferAt" value={at} onChange={setAt} />
      <Notice kind="error">{error}</Notice>
    </Dialog>
  );
}
