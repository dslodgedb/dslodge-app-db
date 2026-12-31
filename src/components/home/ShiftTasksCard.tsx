import { useCallback, useState } from "react";
import { Link } from "react-router-dom";
import { ArrowRight, Square } from "lucide-react";
import { useI18n } from "@/i18n";
import { pickTitle } from "@/lib/occurrences";
import { supabase } from "@/lib/supabase";
import { formatTime, operationalDay, shiftOf } from "@/lib/time";
import { useLatestRequest } from "@/lib/useLatestRequest";
import { useRefresh } from "@/lib/useRefresh";
import { Skeleton } from "../Skeleton";

type Task = { task_id: string; title: Record<string, string>; suggested_time: string | null; due_at: string | null; signatures: unknown[] };
type Pending = { operational_day: string; shift: string; overdue: boolean };
const FIRST = 4;

/** Tarefas do turno em andamento: atrasadas primeiro, feitas recolhidas. Só leitura; assina-se em Daily Tasks. */
export function ShiftTasksCard({ lodgeId, now }: { lodgeId: string; now: Date }) {
  const { t, locale } = useI18n();
  const day = operationalDay(now), shift = shiftOf(now), key = `${lodgeId}|${day}|${shift}`;
  const latest = useLatestRequest();
  const [state, setState] = useState<{ key: string; tasks: Task[]; earlier: number } | null>(null);
  const [failed, setFailed] = useState(false);
  const [showDone, setShowDone] = useState(false);

  const load = useCallback(() => {
    const isLatest = latest();
    void (async () => {
      const [mine, pending] = await Promise.all([
        supabase.rpc("shift_tasks", { p_lodge: lodgeId, p_day: day, p_shift: shift }),
        supabase.rpc("pending_tasks", { p_lodge: lodgeId }),
      ]);
      if (mine.error || pending.error) throw mine.error ?? pending.error;
      const earlier = ((pending.data ?? []) as Pending[]).filter((p) => p.operational_day !== day || p.shift !== shift).length;
      if (isLatest()) { setState({ key: `${lodgeId}|${day}|${shift}`, tasks: (mine.data ?? []) as Task[], earlier }); setFailed(false); }
    })().catch(() => { if (isLatest()) setFailed(true); });
  }, [lodgeId, day, shift, latest]);
  useRefresh(load);

  const data = state?.key === key ? state : null; // tarefas de outro turno não valem
  const done = data?.tasks.filter((x) => x.signatures.length > 0) ?? [];
  const isLate = (x: Task) => !!x.due_at && new Date(x.due_at) < now;
  const open = (data?.tasks.filter((x) => x.signatures.length === 0) ?? []).sort((a, b) => Number(isLate(b)) - Number(isLate(a)));
  const time = (x: Task) => (x.due_at ? formatTime(x.due_at, locale) : x.suggested_time);

  return (
    <section className="card home-card shift-tasks">
      <h2>{t("home.shiftTasks")}</h2>
      {failed && <p className="warn-text small-text" role="status">{t("home.tasksFailed")}</p>}
      {!data ? !failed && <Skeleton rows={3} label={t("app.loading")} />
        : data.tasks.length === 0 ? <p className="muted">{t("home.noTasks")}</p>
        : (
          <>
            <p className="home-figure">{t("home.tasksDone", { done: done.length, total: data.tasks.length })}</p>
            {open.length > 0 && (
              <ul className="home-tasks">
                {open.slice(0, FIRST).map((x) => (
                  <li key={x.task_id} className={isLate(x) ? "is-late" : undefined}>
                    <Link to="/tasks"><Square size={16} aria-hidden="true" /><span className="home-task-title">{pickTitle(x.title, locale)}</span>
                    {(time(x) || isLate(x)) && <span className="home-task-time">{time(x)}{isLate(x) && ` · ${t("today.stateLate")}`}</span>}</Link>
                  </li>
                ))}
              </ul>
            )}
            {open.length > FIRST && <p className="muted small-text">{t("home.tasksMore", { n: open.length - FIRST })}</p>}
            {done.length > 0 && <button type="button" className="small" aria-expanded={showDone} onClick={() => setShowDone(!showDone)}>{t("home.tasksCompleted", { n: done.length })}</button>}
            {showDone && <ul className="home-tasks is-done">{done.map((x) => <li key={x.task_id}><span>{pickTitle(x.title, locale)}</span></li>)}</ul>}
          </>
        )}
      <p className="home-links">
        {data && data.earlier > 0 && <Link className="home-link warn-text" to="/tasks">{t("home.tasksEarlier", { n: data.earlier })}</Link>}
        <Link className="home-link" to="/tasks">{t("home.openTasks")}<ArrowRight size={16} aria-hidden="true" /></Link>
      </p>
    </section>
  );
}
