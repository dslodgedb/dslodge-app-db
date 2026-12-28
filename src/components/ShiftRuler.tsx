import { Link } from "react-router-dom";
import { useAuth } from "@/auth/AuthProvider";
import { useI18n } from "@/i18n";
import { rulerPosition, type RulerTick } from "@/lib/shiftRuler";
import { formatTime } from "@/lib/time";
import { useRulerTicks } from "@/lib/useRulerTicks";

const HOURS = ["07", "10", "13", "16", "19", "22", "01", "04", "07"];

/**
 * Assinatura visual do DS Lodge: a régua do dia operacional (07:00 → 07:00) com as rondas
 * e os checks de cada Lodge — feitos, atrasados, vencendo e por vir — e o "agora".
 */
export function ShiftRuler({ lodgeIds }: { lodgeIds: string[] }) {
  const { t, locale } = useI18n();
  const { lodges } = useAuth();
  const { rows, error, day, now } = useRulerTicks(lodgeIds);
  const nowPos = rulerPosition(day, now);
  const stateLabel = (s: RulerTick["state"]) =>
    s === "done" ? t("today.stateDone") : s === "late" ? t("today.stateLate") : s === "due" ? t("today.stateDue") : t("today.stateUpcoming");

  return (
    <section className="ruler-card" aria-label={t("today.rulerTitle")}>
      <header className="ruler-head">
        <h2>{t("today.rulerTitle")}</h2>
        <ul className="ruler-legend" aria-hidden="true">
          <li><i className="tick-dot is-done" />{t("today.stateDone")}</li>
          <li><i className="tick-dot is-late" />{t("today.stateLate")}</li>
          <li><i className="tick-dot is-upcoming" />{t("today.stateUpcoming")}</li>
        </ul>
      </header>
      {error && <p className="warn-text small-text" role="status">{t("home.rulerFailed")}</p>}
      <div className="ruler-rows">
        {(rows ?? lodgeIds.map((id) => ({ lodgeId: id, name: lodges.find((l) => l.id === id)?.short_name ?? "", ticks: [] }))).map((row) => {
          const rounds = row.ticks.filter((x) => x.kind === "round" || x.kind === "check");
          const past = rounds.filter((x) => x.state !== "upcoming");
          const checks = row.ticks.filter((x) => x.kind === "check");
          return (
            <div className="ruler-row" key={row.lodgeId}>
              <div className="ruler-label">
                <span className="ruler-lodge">{row.name}</span>
                <Link to="/handover" className="ruler-stat">
                  <span>{t("today.rulerRounds", { done: past.filter((x) => x.state === "done").length, total: past.length })}</span>
                  <span>{t("today.rulerChecks", { done: checks.filter((x) => x.state === "done").length, total: checks.length })}</span>
                </Link>
              </div>
              <div className="ruler-track">
                <div className="ruler-past" style={{ width: `${nowPos * 100}%` }} />
                <div className="ruler-night" style={{ left: "50%" }} />
                {row.ticks.map((x) => (
                  <span
                    key={`${x.kind}-${x.slot}`}
                    className={`ruler-tick kind-${x.kind} is-${x.state}`}
                    style={{ left: `${x.position * 100}%` }}
                    title={`${x.kind === "check" ? t("today.check") : t("today.round")} ${x.slot} · ${stateLabel(x.state)}`}
                  >
                    {x.kind === "check" && <em>{x.slot}</em>}
                  </span>
                ))}
                <span className="ruler-now" style={{ left: `${nowPos * 100}%` }}>
                  <em>{formatTime(now, locale)}</em>
                </span>
              </div>
            </div>
          );
        })}
      </div>
      <div className="ruler-hours" aria-hidden="true">
        {HOURS.map((h, i) => (
          <span key={i} style={{ left: `${(i / 8) * 100}%` }}>{h}</span>
        ))}
      </div>
    </section>
  );
}
