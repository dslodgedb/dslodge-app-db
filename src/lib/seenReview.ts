import { operationalDay, shiftOf, dublinParts } from "./time";

export const SEEN_REVIEW_MINUTES = 30;

export type ReviewWindow = { shift: "day" | "night"; day: string; endsAtLabel: "19:00" | "07:00" };

/**
 * Janela da revisão do Seen: os 30 minutos finais de cada turno (Day 07–19, Night 19–07, relógio de Dublin).
 * Fora dela devolve null. O dia é o dia operacional do turno (o Night das 06:40 pertence ao dia anterior).
 */
export function reviewWindow(now: Date): ReviewWindow | null {
  const { hour, minute } = dublinParts(now);
  const inLast30 = minute >= 60 - SEEN_REVIEW_MINUTES;
  if (!inLast30) return null;
  if (hour === 18) return { shift: shiftOf(now), day: operationalDay(now), endsAtLabel: "19:00" };
  if (hour === 6) return { shift: shiftOf(now), day: operationalDay(now), endsAtLabel: "07:00" };
  return null;
}
