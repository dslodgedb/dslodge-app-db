import { useCallback, useEffect, useState } from "react";
import { Check } from "lucide-react";
import { useAuth } from "@/auth/AuthProvider";
import { useI18n } from "@/i18n";
import { supabase } from "@/lib/supabase";
import { errorKey } from "@/lib/errors";
import { pickTitle } from "@/lib/occurrences";
import { formatTime } from "@/lib/time";
import { staffName } from "@/lib/types";
import { useLatestRequest } from "@/lib/useLatestRequest";
import { useStaffList } from "@/lib/useStaffList";
import { DateInput } from "@/components/DateInput";
import { LoadFailed } from "@/components/LoadFailed";
import { Notice } from "@/components/Notice";
import { RowMenu } from "@/components/residents/RowMenu";
import { Skeleton } from "@/components/Skeleton";
import { Tabs } from "@/components/Tabs";
import { useToast } from "@/components/Toast";
import { RemoveTasksDialog } from "./RemoveTasksDialog";
import { ExtraTaskDialog, RecurringTaskDialog } from "./TaskDialogs";
import type { ShiftTask, Sign, TaskShift, Template } from "./types";

/** Tarefas de um turno: assinar; a gestão também edita e tira só deste turno. */
export function TodayTab({ lodgeId, day, shift, templates, canWrite, sign, onDay, onShift, onChanged }: {
  lodgeId: string;
  day: string;
  shift: TaskShift;
  templates: Template[];
  canWrite: boolean;
  sign: Sign;
  onDay: (day: string) => void;
  onShift: (shift: TaskShift) => void;
  onChanged: () => void;
}) {
  const { t, locale } = useI18n();
  const { isManagement } = useAuth();
  const toast = useToast();
  const staffList = useStaffList();
  const [tasks, setTasks] = useState<ShiftTask[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [editing, setEditing] = useState<ShiftTask | null>(null);
  const [removing, setRemoving] = useState<ShiftTask | null>(null);
  const begin = useLatestRequest();

  const load = useCallback(async () => {
    const isLatest = begin();
    setTasks(null);
    setFailed(false);
    const { data, error } = await supabase.rpc("shift_tasks", { p_lodge: lodgeId, p_day: day, p_shift: shift });
    if (!isLatest()) return;
    if (error) return setFailed(true);
    setTasks((data ?? []) as ShiftTask[]);
  }, [lodgeId, day, shift, begin]);
  useEffect(() => { void load(); }, [load]);

  async function signHere(task: ShiftTask) {
    setBusyId(task.task_id);
    const ok = await sign({ kind: task.kind, task_id: task.task_id, day, shift });
    setBusyId(null);
    if (ok) await load();
  }
  async function reassign(taskId: string) {
    const { error } = await supabase.rpc("reassign_extra_task", { p_extra: taskId });
    if (error) return toast.error(t(errorKey(error)));
    toast.success(t("residents.saved"));
    await load();
  }
  const done = (text?: string) => {
    setEditing(null);
    setRemoving(null);
    if (text) toast.success(text);
    void load();
    onChanged();
  };

  const nameOf = (id: string | null) => staffName(staffList.find((s) => s.id === id)) || "—";
  // Função de quem assinou: Office / Float (termos de trabalho) ou o perfil.
  const functionLabel = (f: string) =>
    f === "office" ? "Office" : f === "float" ? "Float" : ["manager", "owner", "developer", "porter"].includes(f) ? t(`users.roles.${f as "manager"}`) : f;
  const isStationAccount = (id: string) => staffList.find((p) => p.id === id)?.role === "station";
  // Sem o modelo carregado (ou já excluído) não se edita: salvar apagaria os dias da semana.
  const templateOf = (task: ShiftTask) => templates.find((x) => x.id === task.task_id);
  const signedCount = (tasks ?? []).filter((x) => x.signatures.length > 0).length;

  const taskRow = (task: ShiftTask) => {
    const signed = task.signatures.length > 0;
    const byFridge = task.signatures.some((s) => isStationAccount(s.staff_id)); // sign_task recusa a conta da casa: só a leitura da geladeira assina por ela
    const title = pickTitle(task.title, locale);
    const items = !isManagement ? [] : [
      ...(task.kind === "extra" || templateOf(task) ? [{ key: "edit", label: t("tasks.edit"), onSelect: () => setEditing(task) }] : []),
      ...(task.kind === "extra" && task.staff_id && !signed ? [{ key: "pass", label: t("tasks.reassign"), onSelect: () => void reassign(task.task_id) }] : []),
      ...(signed ? [] : [{ key: "remove", label: t("tasks.removeFromShift"), danger: true, onSelect: () => setRemoving(task) }]),
    ];
    return (
      <li key={`${task.kind}-${task.task_id}`} className={`task-item${signed ? " is-done" : ""}`}>
        <span className="task-time">{task.suggested_time ?? "—"}</span>
        <div className="task-main">
          <span className="task-title">{title}</span>
          <span className="task-meta">
            {signed && <span className="tag tag-ok task-done"><Check size={14} aria-hidden="true" />{t("tasks.done")}</span>}
            {task.staff_id && <span className="tag tag-kind">{t("tasks.forPerson", { name: nameOf(task.staff_id) })}</span>}
            {task.signatures.map((s) => (
              <span key={s.staff_id} className="sig">
                {isStationAccount(s.staff_id) ? t("tasks.byFridge", { time: formatTime(s.signed_at, locale) }) : t("tasks.signedBy", { name: nameOf(s.staff_id), function: functionLabel(s.duty_function), time: formatTime(s.signed_at, locale) })}
              </span>
            ))}
          </span>
        </div>
        <div className="task-actions">
          {canWrite && !byFridge && (
            <button className={signed ? "small task-sign" : "small primary task-sign"} disabled={busyId === task.task_id} onClick={() => void signHere(task)}>
              {t("tasks.sign")}
            </button>
          )}
          {items.length > 0 && <RowMenu label={t("residents.moreFor", { name: title })} items={items} />}
        </div>
      </li>
    );
  };

  return (
    <>
      <div className="toolbar">
        <DateInput value={day} onChange={(v) => v && onDay(v)} aria-label={t("sheet.day")} />
        <Tabs size="sm" label={t("tasks.shift")} value={shift} onChange={(v) => onShift(v as TaskShift)}
          items={[{ value: "day", label: t("tasks.shiftDay") }, { value: "night", label: t("tasks.shiftNight") }]} />
        {tasks && <span className="progress-text">{signedCount}/{tasks.length}</span>}
      </div>
      {failed ? <LoadFailed onRetry={load} /> : tasks === null ? (
        <div className="card"><Skeleton rows={8} label={t("app.loading")} /></div>
      ) : tasks.length === 0 ? (
        <div className="card empty-state"><p className="muted">{t("tasks.none")}</p></div>
      ) : (
        <>
          {signedCount === tasks.length && <Notice kind="success">{t("tasks.allDone")}</Notice>}
          <ul className="task-list">{tasks.map(taskRow)}</ul>
        </>
      )}
      {editing?.kind === "template" && <RecurringTaskDialog lodgeId={lodgeId} editing={templateOf(editing)} onClose={() => setEditing(null)} onDone={() => done(t("tasks.updated"))} />}
      {editing?.kind === "extra" && <ExtraTaskDialog lodgeId={lodgeId} day={day} shift={shift} editing={editing} onClose={() => setEditing(null)} onDone={() => done(t("tasks.updated"))} />}
      {removing && (
        <RemoveTasksDialog lodgeId={lodgeId} title={pickTitle(removing.title, locale)} items={[{ kind: removing.kind, task_id: removing.task_id, day, shift }]}
          onClose={() => setRemoving(null)} onDone={() => done()} />
      )}
    </>
  );
}
