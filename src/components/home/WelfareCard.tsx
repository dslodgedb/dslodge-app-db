import { Link } from "react-router-dom";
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
  const label = { done: t("today.stateDone"), late: t("today.stateLate"), next: t("home.nextStep"), upcoming: t("today.stateUpcoming") };
  const act = steps?.filter((s) => s.state === "late" || s.state === "next") ?? [];
  return (
    <section className="card home-card">
      <h2>{t("home.welfare")}</h2>
      {error && <p className="warn-text small-text" role="status">{t("home.rulerFailed")}</p>}
      {!steps ? !error && <Skeleton rows={2} label={t("app.loading")} /> : steps.length > 0 && (
        <>
          <p className="home-figure">{t("home.stepsDone", { done: steps.filter((s) => s.state === "done").length, total: steps.length })}</p>
          <StepRuler label={t("home.welfare")} steps={steps.map((s) => ({ key: s.slot, label: s.slot, state: s.state, stateLabel: label[s.state], hint: s.kind === "check" ? t("today.check") : undefined }))} />
          <p className="home-links">
            {act.map((s) => (
              <Link key={s.slot} className={`home-link${s.state === "late" ? " is-late" : ""}`} to={s.kind === "check" ? "/sheet" : "/handover"}>
                {t(s.kind === "check" ? "home.openCheck" : "home.openRound", { slot: s.slot })}
              </Link>
            ))}
            {act.length === 0 && <span className="muted">{t("home.shiftComplete")}</span>}
          </p>
        </>
      )}
    </section>
  );
}
