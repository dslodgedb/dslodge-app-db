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
