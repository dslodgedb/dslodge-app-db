import { useState } from "react";
import { AlertTriangle, Check } from "lucide-react";
import { useI18n } from "@/i18n";
import { slotInstant } from "@/lib/presence";
import { shiftOf } from "@/lib/time";

const HOUR = 60 * 60_000;

/** Welfare Checks do turno, um botão por horário (um clique grava "Welfare Check Done"); Full day mostra os doze. */
export function RoundStrip({ slots, done, day, now, canWrite, onDone }: { slots: string[]; done: Set<string>; day: string; now: Date; canWrite: boolean; onDone: (slot: string) => void }) {
  const { t } = useI18n();
  const [full, setFull] = useState(false);
  const at = (slot: string) => slotInstant(day, slot).getTime();
  const next = slots.find((s) => !done.has(s) && at(s) + HOUR / 2 > now.getTime());
  const isLate = (slot: string) => !done.has(slot) && at(slot) + HOUR / 2 <= now.getTime();
  const shown = full ? slots : slots.filter((s) => shiftOf(slotInstant(day, s)) === shiftOf(now));
  // Atrasos do outro turno do dia não somem: o botão diz quantos são.
  const hiddenLate = slots.filter((s) => !shown.includes(s) && isLate(s)).length;
  return (
    <section className="card rounds-strip" aria-label={t("home.welfare")}>
      <h2>{t("home.welfare")}</h2>
      <div className="rounds-list">
        {shown.map((slot) => {
          const isDone = done.has(slot);
          const late = isLate(slot);
          const state = isDone ? "done" : late ? "late" : slot === next ? "next" : "upcoming";
          return (
            <button key={slot} type="button" className={`round-chip is-${state}`} title={late ? t("handover.roundPending") : undefined}
              disabled={isDone || !canWrite || at(slot) > now.getTime() + HOUR /* até 60 min antes (Beta) */} onClick={() => onDone(slot)}>
              {isDone && <Check size={14} aria-hidden="true" />}
              {late && <AlertTriangle size={14} aria-hidden="true" />}
              {slot}
              {state === "done" || state === "upcoming" ? <span className="sr-only"> {t(isDone ? "today.stateDone" : "today.stateUpcoming")}</span> : <span> {t(late ? "home.late" : "home.nextStep")}</span>}
            </button>
          );
        })}
      </div>
      <button type="button" className={`notice-link${hiddenLate ? " is-late" : ""}`} aria-pressed={full} onClick={() => setFull(!full)}>{hiddenLate ? t("handover.fullDayLate", { n: hiddenLate }) : t("handover.fullDay")}</button>
    </section>
  );
}
