import { useState } from "react";
import { useAuth } from "@/auth/AuthProvider";
import { useI18n } from "@/i18n";
import { supabase } from "@/lib/supabase";
import { errorKey } from "@/lib/errors";
import { durationLabel, pickTitle } from "@/lib/occurrences";
import { formatCivilDate } from "@/lib/time";
import { RowMenu } from "@/components/residents/RowMenu";
import { useToast } from "@/components/Toast";
import { RemoveTasksDialog } from "./RemoveTasksDialog";
import { ExtraTaskDialog } from "./TaskDialogs";
import type { PendingTask, Sign, TaskSlot } from "./types";

const keyOf = (p: PendingTask) => `${p.kind}-${p.task_id}-${p.operational_day}-${p.shift}`;
const slotOf = (p: PendingTask): TaskSlot => ({ kind: p.kind, task_id: p.task_id, day: p.operational_day, shift: p.shift });

/** Atrasadas por dia: assinar; a gestão também tira uma ou várias, com um motivo só. */
export function LateTab({ lodgeId, late, now, canWrite, sign, onChanged }: { lodgeId: string; late: PendingTask[]; now: Date; canWrite: boolean; sign: Sign; onChanged: () => void }) {
  const { t, locale } = useI18n();
  const { isManagement } = useAuth();
  const toast = useToast();
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [removing, setRemoving] = useState<PendingTask[] | null>(null);
  const [editing, setEditing] = useState<(PendingTask & { due_at: string | null }) | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  // Só vale o que ainda está na lista.
  const chosen = late.filter((p) => picked.has(keyOf(p)));
  const days = [...new Set(late.map((p) => p.operational_day))];
  const toggle = (key: string) => setPicked((s) => { const next = new Set(s); if (!next.delete(key)) next.add(key); return next; });

  async function signLate(p: PendingTask) {
    setBusy(keyOf(p));
    if (await sign(slotOf(p))) onChanged();
    setBusy(null);
  }
  async function edit(p: PendingTask) {
    // A lista não traz o prazo: sem buscá-lo, salvar o apagaria.
    const { data, error } = await supabase.from("task_extras").select("due_at").eq("id", p.task_id).limit(1);
    if (error) return toast.error(t(errorKey(error)));
    setEditing({ ...p, due_at: (data as { due_at: string | null }[] | null)?.[0]?.due_at ?? null });
  }

  if (late.length === 0) return <div className="card empty-state"><p className="muted">{t("tasks.noLate")}</p></div>;
  return (
    <>
      {isManagement && (
        <div className="toolbar">
          <label className="inline-check">
            <input type="checkbox" checked={chosen.length === late.length} onChange={(e) => setPicked(new Set(e.target.checked ? late.map(keyOf) : []))} />
            {t("tasks.selectAll")}
          </label>
          <button type="button" disabled={chosen.length === 0} onClick={() => setRemoving(chosen)}>{t("tasks.removeSelected", { n: chosen.length })}</button>
        </div>
      )}
      {days.map((d) => (
        <section key={d} className="late-day">
          <h2 className="section-title">{formatCivilDate(d, locale)}</h2>
          <ul className="task-list">
            {late.filter((p) => p.operational_day === d).map((p) => {
              const title = pickTitle(p.title, locale);
              return (
                <li key={keyOf(p)} className="task-item is-late">
                  {isManagement
                    ? <label className="late-pick"><input type="checkbox" checked={picked.has(keyOf(p))} onChange={() => toggle(keyOf(p))} aria-label={`${title}, ${formatCivilDate(d, locale)}`} />{t(p.shift === "day" ? "tasks.shiftDay" : "tasks.shiftNight")}</label>
                    : <span className="task-time">{t(p.shift === "day" ? "tasks.shiftDay" : "tasks.shiftNight")}</span>}
                  <div className="task-main">
                    <span className="task-title">{title}</span>
                    <span className="task-meta warn-text">{t("tasks.overdueFor", { time: durationLabel(now.getTime() - new Date(p.overdue_since ?? now).getTime()) })}</span>
                  </div>
                  <div className="task-actions">
                    {canWrite && <button className="small primary task-sign" disabled={busy === keyOf(p)} onClick={() => void signLate(p)}>{t("tasks.sign")}</button>}
                    {isManagement && (
                      <RowMenu label={t("residents.moreFor", { name: title })} items={[
                        ...(p.kind === "extra" ? [{ key: "edit", label: t("tasks.edit"), onSelect: () => void edit(p) }] : []),
                        { key: "remove", label: t("tasks.removeFromShift"), danger: true, onSelect: () => setRemoving([p]) },
                      ]} />
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        </section>
      ))}
      {removing && (
        <RemoveTasksDialog lodgeId={lodgeId} items={removing.map(slotOf)} title={removing.length === 1 ? pickTitle(removing[0].title, locale) : undefined}
          onClose={() => setRemoving(null)} onDone={() => { setRemoving(null); setPicked(new Set()); onChanged(); }} />
      )}
      {editing && (
        <ExtraTaskDialog lodgeId={lodgeId} day={editing.operational_day} shift={editing.shift} editing={editing}
          onClose={() => setEditing(null)} onDone={() => { setEditing(null); toast.success(t("tasks.updated")); onChanged(); }} />
      )}
    </>
  );
}
