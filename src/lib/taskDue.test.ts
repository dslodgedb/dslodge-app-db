import { describe, expect, it } from "vitest";
import { dueTasks, type DueTask } from "./taskDue";

const T = (id: string, time: string | null, due: string | null = null, signed = false): DueTask => ({
  kind: due ? "extra" : "template", task_id: id, title: { "en-IE": id }, suggested_time: time, due_at: due, signatures: signed ? [{ staff_id: "x" }] : [],
});
const at = (iso: string) => new Date(iso).getTime();

describe("Daily Tasks: quais tarefas já chegaram na hora", () => {
  it("tarefa com horário de referência aparece quando a hora chega e some quando é assinada", () => {
    const tasks = [T("a", "07:30"), T("b", "09:00"), T("c", "07:30", null, true)];
    expect(dueTasks(tasks, "2026-12-01", at("2026-12-01T07:29:00Z"), {}).map((t) => t.task_id)).toEqual([]);
    expect(dueTasks(tasks, "2026-12-01", at("2026-12-01T07:31:00Z"), {}).map((t) => t.task_id)).toEqual(["a"]);
    expect(dueTasks(tasks, "2026-12-01", at("2026-12-01T09:05:00Z"), {}).map((t) => t.task_id)).toEqual(["a", "b"]);
  });
  it("extra com prazo (due_at) usa o prazo", () => {
    const tasks = [T("x", null, "2026-12-01T12:15:00Z")];
    expect(dueTasks(tasks, "2026-12-01", at("2026-12-01T12:10:00Z"), {})).toEqual([]);
    expect(dueTasks(tasks, "2026-12-01", at("2026-12-01T12:16:00Z"), {}).map((t) => t.task_id)).toEqual(["x"]);
  });
  it("horário da madrugada (antes das 07:00) pertence ao dia seguinte do dia operacional", () => {
    const tasks = [T("n", "01:00")];
    expect(dueTasks(tasks, "2026-12-01", at("2026-12-01T23:00:00Z"), {})).toEqual([]);
    expect(dueTasks(tasks, "2026-12-01", at("2026-12-02T01:05:00Z"), {}).map((t) => t.task_id)).toEqual(["n"]);
  });
  it("'Later' adia a tarefa até o horário combinado; sem horário de referência não há pop-up", () => {
    const tasks = [T("a", "07:30"), T("z", null)];
    const snooze = { a: at("2026-12-01T07:45:00Z") };
    expect(dueTasks(tasks, "2026-12-01", at("2026-12-01T07:40:00Z"), snooze)).toEqual([]);
    expect(dueTasks(tasks, "2026-12-01", at("2026-12-01T07:46:00Z"), snooze).map((t) => t.task_id)).toEqual(["a"]);
  });
});
