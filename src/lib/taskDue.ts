import { slotInstant } from "./presence";

/** Tarefa como vem de shift_tasks (só o que o aviso precisa). */
export type DueTask = {
  kind: "template" | "extra";
  task_id: string;
  title: Record<string, string>;
  suggested_time: string | null;
  due_at: string | null;
  signatures: unknown[];
};

/** Instante em que a tarefa "chega na hora": prazo do extra, ou horário de referência no dia operacional. Sem nenhum dos dois: nunca. */
export function taskInstant(task: DueTask, day: string): number | null {
  if (task.due_at) return new Date(task.due_at).getTime();
  if (task.suggested_time) return slotInstant(day, task.suggested_time).getTime();
  return null;
}

/** Tarefas não assinadas cuja hora já chegou e que não estão adiadas ("Later" guarda até quando adiar). */
export function dueTasks(tasks: DueTask[], day: string, nowMs: number, snoozedUntil: Record<string, number>): DueTask[] {
  return tasks.filter((t) => {
    if (t.signatures.length > 0) return false;
    const at = taskInstant(t, day);
    if (at === null || at > nowMs) return false;
    return (snoozedUntil[t.task_id] ?? 0) <= nowMs;
  });
}
