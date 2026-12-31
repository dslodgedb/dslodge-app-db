import { useI18n } from "@/i18n";
import { shiftSteps } from "@/lib/shiftSteps";
import type { useRulerTicks } from "@/lib/useRulerTicks";
import { StepRuler } from "../StepRuler";
import { Skeleton } from "../Skeleton";

/** Horários do turno, com o caminho para o que está atrasado e para o próximo. */
export function WelfareCard({ ruler }: { ruler: ReturnType<typeof useRulerTicks> }) {
  const { t } = useI18n();
  const { rows, error, day, now } = ruler;
  const steps = rows?.[0] ? shiftSteps(rows[0].ticks, day, now) : null;
  const label = { done: t("today.stateDone"), late: t("home.late"), next: t("home.nextStep"), upcoming: t("today.stateUpcoming") };
  return (
    <section className="card home-card welfare-card">
      <div className="welfare-title">
        <h2>{t("home.welfare")}</h2>
        {steps && steps.length > 0 && <p className="muted small-text">{t("home.stepsDone", { done: steps.filter((s) => s.state === "done").length, total: steps.length })}</p>}
      </div>
      {error && <p className="warn-text small-text" role="status">{t("home.rulerFailed")}</p>}
      {!steps ? !error && <Skeleton rows={1} label={t("app.loading")} /> : steps.length > 0 && (
        <StepRuler pills label={t("home.welfare")} steps={steps.map((s) => ({
          key: s.slot, label: s.slot, state: s.state, stateLabel: label[s.state], hint: s.kind === "check" ? t("today.check") : undefined,
          link: s.state === "late" || s.state === "next" ? { to: s.kind === "check" ? "/sheet" : "/handover", label: t(s.kind === "check" ? "home.openCheck" : "home.openRound", { slot: s.slot }) } : undefined,
        }))} />
      )}
    </section>
  );
}
