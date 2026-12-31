import type { StepState } from "@/components/StepRuler";
import { slotInstant } from "./presence";
import { operationalDay } from "./time";

/** Passo só com o que está registrado: sem registro, não há data nem pessoa. */
export type RawStep = { key: string; state: StepState; at: string | null; by: string | null };

type CheckRun = { slot: string; status: string; checked_at: string | null; performed_by: string | null };

/** Check-Ins do dia. Folha aberta e não lançada é a etapa atual; vencida e nunca aberta está atrasada; só o dia em curso tem próximo. */
export function checkSteps(slots: string[], runs: CheckRun[], day: string, now: Date): RawStep[] {
  const due = (slot: string) => slotInstant(day, slot).getTime() <= now.getTime();
  const next = day === operationalDay(now) ? slots.find((s) => !due(s) && !runs.some((r) => r.slot === s)) : undefined;
  return slots.map((slot) => {
    const run = runs.find((r) => r.slot === slot);
    if (run?.status === "launched") return { key: slot, state: "done", at: run.checked_at, by: run.performed_by };
    return { key: slot, state: run ? "current" : due(slot) ? "late" : slot === next ? "next" : "upcoming", at: null, by: null };
  });
}

type TicketSteps = { status: string; created_at: string; created_by: string; resolved_at: string | null };
type TicketEvent = { kind: string; from_value?: string | null; to_value: string | null; staff_id: string | null; at: string };
export type TicketFlag = "on_hold" | "reopened" | null;

/**
 * Pedido de manutenção: Open, In progress, Resolved. Ao sair de Resolved começa outra volta e as datas da anterior não valem.
 * On hold não é etapa: fica na última em que estava. Cancelado termina a régua no lugar de Resolved. `events` nulo = histórico não carregado.
 */
export function maintenanceSteps(ticket: TicketSteps, events: TicketEvent[] | null): { steps: RawStep[]; flag: TicketFlag } {
  if (ticket.status === "cancelled") {
    const end = (events ?? []).filter((e) => e.kind === "cancelled").sort((a, b) => Date.parse(a.at) - Date.parse(b.at)).at(-1);
    const { steps, flag } = maintenanceSteps({ ...ticket, status: end?.from_value ?? "open" }, events);
    // Só as etapas em que o pedido chegou a estar.
    const before = steps.filter((s) => s.key !== "resolved" && (s.state === "current" || s.state === "done"));
    return { flag: flag === "on_hold" ? null : flag, steps: [...before.map((s) => ({ ...s, state: "done" as const })), { key: "cancelled", state: "current", at: end?.at ?? null, by: end?.staff_id ?? null }] };
  }
  const { status } = ticket;
  const moves = (events ?? []).filter((e) => e.kind === "status").sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
  const restarts = (e: TicketEvent, i: number) => e.to_value === "reopened" || (moves[i - 1]?.to_value === "resolved" && e.to_value !== "resolved");
  const start = moves.reduce((last, e, i) => (restarts(e, i) ? i : last), -1);
  const round = moves.slice(Math.max(0, start));

  const known = status === "on_hold" ? round.filter((e) => e.to_value !== "on_hold").at(-1)?.to_value ?? "open" : status;
  const present = known === "in_progress" ? 1 : known === "resolved" ? 2 : 0;
  // De volta a Open, o trabalho anterior não conta mais como a etapa em curso.
  const lastOpen = round.reduce((last, e, i) => (e.to_value === "open" || e.to_value === "reopened" ? i : last), -1);
  const work = round.slice(lastOpen + 1).find((e) => e.to_value === "in_progress");
  const end = round.filter((e) => e.to_value === "resolved").at(-1);

  const again = start >= 0 && (moves[start].to_value === "reopened" || moves[start].to_value === "open") ? moves[start] : null;
  const opened = again ? { at: again.at, by: again.staff_id } : status === "reopened" ? { at: null, by: null } : { at: ticket.created_at, by: ticket.created_by };
  const flag: TicketFlag = status === "on_hold" ? "on_hold" : status === "reopened" || (start >= 0 && status !== "resolved") ? "reopened" : null;
  const lost = events === null && status === "on_hold"; // sem histórico não dá para saber em que etapa parou

  return {
    flag,
    steps: [
      { key: "open", state: present === 0 && !lost ? "current" : "done", ...opened },
      { key: "in_progress", state: lost ? "unknown" : present === 1 ? "current" : present === 0 ? "upcoming" : work ? "done" : "unknown", at: present > 0 ? work?.at ?? null : null, by: present > 0 ? work?.staff_id ?? null : null },
      { key: "resolved", state: present === 2 ? "done" : "upcoming", at: present === 2 ? end?.at ?? ticket.resolved_at : null, by: present === 2 ? end?.staff_id ?? null : null },
    ],
  };
}

type OrderSteps = { status: "created" | "placed" | "awaiting" | "delivered"; created_at: string; delivered_at: string | null; delivered_by: string | null; placed_at?: string | null };

/** Pedido de compra. "Awaiting Delivery" não tem data porque o sistema não a guarda. */
export function purchaseSteps(o: OrderSteps): RawStep[] {
  const keys = ["created", "placed", "awaiting", "delivered"] as const;
  const present = keys.indexOf(o.status);
  const when = { created: o.created_at, placed: o.placed_at ?? null, awaiting: null, delivered: o.delivered_at };
  return keys.map((key, i) => ({
    key,
    state: i < present || o.status === "delivered" ? "done" : i === present ? "current" : "upcoming",
    at: i <= present ? when[key] : null,
    by: key === "delivered" && i <= present ? o.delivered_by : null,
  }));
}
