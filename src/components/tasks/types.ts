export type TaskShift = "day" | "night";
type Signature = { staff_id: string; duty_function: string; signed_at: string };
export type ShiftTask = {
  kind: "template" | "extra";
  task_id: string;
  title: Record<string, string>;
  suggested_time: string | null;
  staff_id: string | null;
  due_at: string | null;
  signatures: Signature[];
};
export type Template = { id: string; title: Record<string, string>; shift: TaskShift; weekdays: number[] | null; suggested_time: string | null; active: boolean; sort_order: number };
export type PendingTask = {
  kind: "template" | "extra";
  task_id: string;
  title: Record<string, string>;
  operational_day: string;
  shift: TaskShift;
  staff_id: string | null;
  overdue: boolean;
  overdue_since: string | null;
};
/** Tarefa num dia e turno: o que se assina ou se tira. */
export type TaskSlot = { kind: "template" | "extra"; task_id: string; day: string; shift: TaskShift };
export type Sign = (task: TaskSlot) => Promise<boolean>;
