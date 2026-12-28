import { slotInstant } from "./presence";
import type { RulerTick } from "./shiftRuler";
import { shiftOf } from "./time";

export type ShiftStep = { slot: string; kind: RulerTick["kind"]; state: "done" | "next" | "late" | "upcoming" };

/** Horários do turno em andamento. O próximo é o primeiro que vence agora ou ainda vem; nada fica feito pelo relógio. */
export function shiftSteps(ticks: RulerTick[], day: string, now: Date): ShiftStep[] {
  const shift = shiftOf(now);
  const mine = ticks.filter((x) => shiftOf(slotInstant(day, x.slot)) === shift);
  const next = mine.find((x) => x.state === "due" || x.state === "upcoming");
  return mine.map((x) => ({ slot: x.slot, kind: x.kind, state: x === next ? "next" : x.state === "due" ? "upcoming" : x.state }));
}
