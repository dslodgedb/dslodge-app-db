import { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { useAuth } from "@/auth/AuthProvider";
import { useI18n } from "@/i18n";
import { useLodgeState } from "@/lib/activeLodge";
import { pickTitle } from "@/lib/occurrences";
import { supabase } from "@/lib/supabase";
import { dueTasks, taskInstant, type DueTask } from "@/lib/taskDue";
import { operationalDay, shiftOf } from "@/lib/time";
import { Dialog } from "./Dialog";

const CHECK_EVERY_MS = 30_000;
const SNOOZE_MS = 10 * 60_000;
const KEY = "tasks.snooze";

const readSnooze = (): Record<string, number> => {
  try { return JSON.parse(sessionStorage.getItem(KEY) ?? "{}") as Record<string, number>; } catch { return {}; }
};
const writeSnooze = (v: Record<string, number>) => {
  try { sessionStorage.setItem(KEY, JSON.stringify(v)); } catch { /* sem armazenamento: só não lembra o adiamento */ }
};

/** Abre um pop-up quando chega a hora de uma Daily Task ainda sem assinatura (horário de referência ou prazo). */
export function TaskDuePrompt() {
  const { t, locale } = useI18n();
  const { canWriteLodge, serverOffsetMs } = useAuth();
  const [lodgeId] = useLodgeState();
  const [due, setDue] = useState<DueTask[]>([]);
  const busy = useRef(false);
  // Referências para o ciclo de verificação não reiniciar a cada renderização.
  const live = useRef({ canWriteLodge, serverOffsetMs });
  live.current = { canWriteLodge, serverOffsetMs };

  const check = useCallback(async () => {
    if (!lodgeId || !live.current.canWriteLodge(lodgeId) || busy.current) return;
    busy.current = true;
    try {
      const now = new Date(Date.now() + live.current.serverOffsetMs);
      const day = operationalDay(now);
      const { data } = await supabase.rpc("shift_tasks", { p_lodge: lodgeId, p_day: day, p_shift: shiftOf(now) });
      setDue(dueTasks(((data ?? []) as DueTask[]), day, now.getTime(), readSnooze()).sort((a, b) => (taskInstant(a, day) ?? 0) - (taskInstant(b, day) ?? 0)));
    } catch {
      /* sem rede: tenta de novo no próximo ciclo */
    } finally {
      busy.current = false;
    }
  }, [lodgeId]);

  useEffect(() => {
    void check();
    const id = window.setInterval(() => void check(), CHECK_EVERY_MS);
    return () => window.clearInterval(id);
  }, [check]);

  if (due.length === 0) return null;
  const later = () => {
    const until = Date.now() + serverOffsetMs + SNOOZE_MS;
    const s = readSnooze();
    for (const x of due) s[x.task_id] = until;
    writeSnooze(s);
    setDue([]);
  };
  return (
    <Dialog
      title={t("tasks.dueTitle")}
      onClose={later}
      footer={
        <>
          <button type="button" className="ghost" onClick={later}>{t("tasks.later")}</button>
          <Link className="button-link primary" to="/tasks" onClick={() => setDue([])}>{t("tasks.openDaily")}</Link>
        </>
      }
    >
      <ul className="due-list">
        {due.map((x) => (
          <li key={x.task_id}><strong>{pickTitle(x.title, locale)}</strong>{x.suggested_time && <span className="due-time">{t("tasks.suggested", { time: x.suggested_time })}</span>}</li>
        ))}
      </ul>
    </Dialog>
  );
}
