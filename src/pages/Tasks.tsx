import { useCallback, useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { useAuth } from "@/auth/AuthProvider";
import { useI18n } from "@/i18n";
import { supabase } from "@/lib/supabase";
import { errorKey } from "@/lib/errors";
import { formatCivilDate, operationalDay, shiftOf } from "@/lib/time";
import { staffName } from "@/lib/types";
import { useLatestRequest } from "@/lib/useLatestRequest";
import { useStaffList } from "@/lib/useStaffList";
import { useLodgeState } from "@/lib/activeLodge";
import { LoadFailed } from "@/components/LoadFailed";
import { LodgeTabs } from "@/components/LodgeTabs";
import { Skeleton } from "@/components/Skeleton";
import { Tabs } from "@/components/Tabs";
import { useToast } from "@/components/Toast";
import { LateTab } from "@/components/tasks/LateTab";
import { ManageTab } from "@/components/tasks/ManageTab";
import { TodayTab } from "@/components/tasks/TodayTab";
import type { PendingTask, Sign, TaskShift, Template } from "@/components/tasks/types";

type View = "shift" | "late" | "manage";

/** Daily Tasks (s.7) em abas: o turno, as atrasadas e, para a gestão, os modelos. A aba fica no endereço (?view=). */
export function Tasks() {
  const { t, locale } = useI18n();
  const { canWriteLodge, isManagement, serverOffsetMs } = useAuth();
  const toast = useToast();
  const staffList = useStaffList();
  const now = new Date(Date.now() + serverOffsetMs);
  const [lodgeId, setLodgeId] = useLodgeState();
  const [params, setParams] = useSearchParams();
  const asked = params.get("view");
  const view: View = asked === "late" || (asked === "manage" && isManagement) ? asked : "shift";
  const setView = (v: string) => setParams((p) => { const next = new URLSearchParams(p); if (v === "shift") next.delete("view"); else next.set("view", v); return next; }, { replace: true });
  const [day, setDay] = useState(() => operationalDay(now));
  const [shift, setShift] = useState<TaskShift>(() => shiftOf(now));
  /** null enquanto carrega ou se falhou: a aba não mostra um zero que não se sabe. */
  const [late, setLate] = useState<PendingTask[] | null>(null);
  const [lateFailed, setLateFailed] = useState(false);
  const [templates, setTemplates] = useState<Template[] | null>(null);
  const [templatesFailed, setTemplatesFailed] = useState(false);
  // Revisão 25/11: a conta da casa assina em nome de quem está no turno aberto (ou de quem for escolhido).
  const [signer, setSigner] = useState("");
  const [shiftPerson, setShiftPerson] = useState("");
  const people = staffList.filter((p) => ["porter", "manager", "owner", "developer"].includes(p.role));
  const beginLate = useLatestRequest();
  const beginTemplates = useLatestRequest();
  const canWrite = canWriteLodge(lodgeId);

  useEffect(() => {
    void supabase.from("handover_shifts").select("staff_id").eq("lodge_id", lodgeId).is("closed_at", null).limit(1)
      .then(({ data }) => setShiftPerson(((data ?? []) as { staff_id: string }[])[0]?.staff_id ?? ""));
  }, [lodgeId]);

  const loadLate = useCallback(async () => {
    const isLatest = beginLate();
    const { data, error } = await supabase.rpc("pending_tasks", { p_lodge: lodgeId });
    if (!isLatest()) return;
    setLateFailed(!!error);
    setLate(error ? null : ((data ?? []) as PendingTask[]).filter((x) => x.overdue));
  }, [lodgeId, beginLate]);
  useEffect(() => { setLate(null); void loadLate(); }, [loadLate]);

  const loadTemplates = useCallback(async () => {
    if (!isManagement) return;
    const isLatest = beginTemplates();
    const { data, error } = await supabase.from("task_templates").select("id, title, shift, weekdays, suggested_time, active, sort_order").eq("lodge_id", lodgeId).is("deleted_at", null).order("sort_order");
    if (!isLatest()) return;
    setTemplatesFailed(!!error);
    setTemplates(error ? null : ((data ?? []) as Template[]));
  }, [isManagement, lodgeId, beginTemplates]);
  useEffect(() => { setTemplates(null); void loadTemplates(); }, [loadTemplates]);

  const changed = () => { void loadLate(); void loadTemplates(); };
  const sign: Sign = async (task) => {
    const { error } = await supabase.rpc("sign_task", { p_kind: task.kind, p_task: task.task_id, p_lodge: lodgeId, p_day: task.day, p_shift: task.shift, p_signed_by: (signer || shiftPerson) || null });
    if (error) { toast.error(t(errorKey(error))); return false; }
    toast.success(t("tasks.signed"));
    void loadLate();
    return true;
  };

  return (
    <section className="page">
      <header className="page-header">
        <div>
          {view === "shift" && <span className="eyebrow">{formatCivilDate(day, locale)} · {shift === "day" ? t("today.shiftDay") : t("today.shiftNight")}</span>}
          <h1>{t("tasks.title")}</h1>
        </div>
        <LodgeTabs value={lodgeId} onChange={setLodgeId} />
      </header>

      <div className="toolbar">
        <Tabs
          label={t("tasks.views")}
          value={view}
          onChange={setView}
          items={[
            { value: "shift", label: t("tasks.shiftTab") },
            { value: "late", label: late ? `${t("tasks.lateTab")} (${late.length})` : t("tasks.lateTab") },
            ...(isManagement ? [{ value: "manage", label: t("tasks.manageTab") }] : []),
          ]}
        />
        {canWrite && !isManagement && (
          <label className="inline">
            {t("tasks.signingAs")}
            <select value={signer || shiftPerson} onChange={(e) => setSigner(e.target.value)}>
              <option value="">{t("handover.filledByChoose")}</option>
              {people.map((p) => <option key={p.id} value={p.id}>{staffName(p)}{p.id === shiftPerson ? ` · ${t("tasks.onShift")}` : ""}</option>)}
            </select>
          </label>
        )}
      </div>

      {view === "shift" && (
        <TodayTab lodgeId={lodgeId} day={day} shift={shift} templates={templates ?? []} canWrite={canWrite} sign={sign} onDay={setDay} onShift={setShift} onChanged={changed} />
      )}
      {view === "late" && (lateFailed ? <LoadFailed onRetry={loadLate} /> : late === null ? <div className="card"><Skeleton rows={8} label={t("app.loading")} /></div> : (
        <LateTab key={lodgeId} lodgeId={lodgeId} late={late} now={now} canWrite={canWrite} sign={sign} onChanged={changed} />
      ))}
      {view === "manage" && (templatesFailed ? <LoadFailed onRetry={loadTemplates} /> : templates === null ? <div className="card"><Skeleton rows={8} label={t("app.loading")} /></div> : (
        <ManageTab lodgeId={lodgeId} templates={templates} day={operationalDay(now)} shift={shiftOf(now)} onChanged={changed} />
      ))}
    </section>
  );
}
