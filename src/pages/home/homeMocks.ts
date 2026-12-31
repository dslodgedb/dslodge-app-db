/** Apoio dos testes das Homes: banco fictício com as mesmas respostas das funções reais. */
import { vi } from "vitest";

export const A = { id: "a", code: "AMIENS", name: "Amiens St.", short_name: "Amiens" };
export const C = { id: "c", code: "CONNOLLY", name: "Connolly", short_name: "Connolly" };
const stats = (lodge_id: string, seen_today: number) => ({ lodge_id, beds_total: 37, out_of_use: 1, occupied: 32, present: 32, out_pending: 0, seen_today, checks_done: 1, checks_total: 3, rounds_done: 5, absences_now: 2 });
const task = (task_id: string, title: string, signed: boolean, due_at: string | null = null) => ({
  kind: "template", task_id, title: { "en-IE": title }, suggested_time: null, staff_id: null, due_at, signatures: signed ? [{ staff_id: "s", signed_at: "2026-12-27T10:00:00Z" }] : [],
});

export const db = {
  lodges: [] as (typeof A)[],
  tasks: [] as ReturnType<typeof task>[],
  earlier: 0,
  shifts: [] as { staff_id: string; opened_at: string }[],
  counts: {} as Record<string, number>,
  fail: [] as string[],
  broken: "", // casa cujas leituras falham
  calls: [] as { name: string; args: Record<string, unknown> }[],
};
export function resetDb(lodges: (typeof A)[]) {
  Object.assign(db, {
    lodges, earlier: 0, shifts: [{ staff_id: "s", opened_at: "2026-12-27T07:00:00Z" }], counts: {}, fail: [], broken: "", calls: [],
    tasks: [task("t1", "Bins out", true), task("t2", "Hoover hall", true), task("t3", "Lock gate", true), task("t4", "Check boiler", true),
      task("t5", "Wipe tables", false), task("t6", "Restock linen", false), task("t7", "Post letters", false, "2026-12-27T12:00:00Z")],
  });
}
const data = (name: string, args: Record<string, unknown>): unknown => {
  switch (name) {
    case "home_dashboard": return { lodges: db.lodges.map((l) => stats(l.id, l.id === "a" ? 29 : 32)), series: [{ day: "2026-12-27", admissions: 0, outs: 0, no_shows: 0, maintenance: 0, occupied: 32 }], maintenance_open: { urgent: 1, normal: 2, low: 0, overdue: 0 } };
    case "pending_counts": return { tasks: db.earlier, maintenance: args.p_lodge === "a" ? 3 : 0, absences: 0, checks: 0, rounds: 0, no_shows: 0, ...db.counts };
    case "attention_items": return {};
    case "presence_alert": return { complete: true, pending_slots: [], without_evidence: [] };
    case "round_slots": return ["08:00", "10:00", "12:00", "14:00", "16:00", "18:00", "20:00", "22:00", "00:00"];
    case "check_slots": return ["12:00", "18:00", "22:00"];
    case "shift_tasks": return db.tasks;
    case "pending_tasks": return Array.from({ length: db.earlier }, (_, i) => ({ task_id: `e${i}`, operational_day: "2026-12-26", shift: "day", overdue: true }));
    case "room_check_runs": return [{ slot: "12:00", status: "launched" }];
    case "handover_entries": return ["08:00", "10:00", "14:00", "16:00", "20:00"].map((round_slot) => ({ round_slot }));
    case "handover_shifts": return db.shifts;
    case "staff_directory": return [];
    default: return [];
  }
};
const answer = (name: string, args: Record<string, unknown>) => {
  db.calls.push({ name, args });
  return db.fail.includes(name) || (db.broken && args.p_lodge === db.broken) ? { data: null, error: { message: "network" } } : { data: data(name, args), error: null };
};
export const supabase = {
  rpc: vi.fn(async (name: string, args: Record<string, unknown> = {}) => answer(name, args)),
  from: (table: string) => {
    const args: Record<string, unknown> = {};
    const q: Record<string, unknown> = {};
    for (const m of ["select", "order", "limit", "lte", "gt", "neq", "is"]) q[m] = () => q;
    q.eq = (k: string, v: unknown) => { args[k] = v; return q; };
    q.then = (ok: (v: unknown) => void) => ok(answer(table, args));
    return q;
  },
};
export const READS = ["home_dashboard", "pending_counts", "attention_items", "round_slots", "check_slots", "shift_tasks", "pending_tasks", "presence_alert"];
