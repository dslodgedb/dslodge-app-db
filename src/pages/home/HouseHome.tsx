import { useNavigate } from "react-router-dom";
import { useAuth } from "@/auth/AuthProvider";
import { useI18n } from "@/i18n";
import { AttentionStrip } from "@/components/home/AttentionStrip";
import { DutyList } from "@/components/home/DutyList";
import { Fold } from "@/components/home/Fold";
import { HouseCard } from "@/components/home/HouseCard";
import { PresenceCard } from "@/components/home/PresenceCard";
import { ShiftTasksCard } from "@/components/home/ShiftTasksCard";
import { WelfareCard } from "@/components/home/WelfareCard";
import { BedBoard } from "@/components/BedBoard";
import { HomeDashboard } from "@/components/HomeDashboard";
import { QuickActions } from "@/components/HomeQuickBar";
import { NoticeBoard } from "@/components/NoticeBoard";
import { PresenceAlertCard } from "@/components/PresenceAlertCard";
import { formatCivilDate, formatClock, formatTime, shiftOf } from "@/lib/time";
import { staffName } from "@/lib/types";
import { houseNumbers, useHouseStats } from "@/lib/useHouseStats";
import { useOccupancy } from "@/lib/useOccupancy";
import { onDutyFor, useOnDuty } from "@/lib/useOnDuty";
import { useRulerTicks } from "@/lib/useRulerTicks";

/** Home do plantão de uma casa. Em `preview` (Admin) mostra o mesmo, sem edição e sem os gráficos, que somam as duas casas.
 * `alertIds`: quem cobre as duas casas (Float, sem posto) recebe alertas e avisos das duas, com os blocos da casa escolhida. */
export function HouseHome({ lodgeId, preview = false, alertIds = [lodgeId] }: { lodgeId: string; preview?: boolean; alertIds?: string[] }) {
  const { t, locale } = useI18n();
  const { lodges, post, isStation } = useAuth();
  const navigate = useNavigate();
  const { posts, loading: dutyLoading } = useOnDuty();
  const ruler = useRulerTicks([lodgeId]);
  const { stats, maintenance, failed } = useHouseStats(lodgeId);
  const { day, now } = ruler;
  const both = alertIds.length > 1;
  const lodge = lodges.find((l) => l.id === lodgeId)?.short_name ?? "";
  const due = ruler.rows?.[0].ticks.filter((x) => x.kind === "check" && x.state === "late") ?? null;
  const rostered = onDutyFor(posts, lodgeId);
  const who = isStation || preview || !post
    ? dutyLoading ? t("app.loading") : rostered ? t("today.rosterOnDuty", { name: staffName(rostered.staff), lodge }) : t("today.rosterNobody", { lodge })
    : post.function === "float" ? t("post.youAreFloat", { time: formatTime(post.started_at, locale) })
    : t("post.youAre", { function: t("post.office"), lodge, time: formatTime(post.started_at, locale) });

  return (
    <>
      <div className="today-top">
        <header className="today-head">
          <span className="eyebrow">{t("today.operationalDay", { date: formatCivilDate(day, locale) })} · {t(shiftOf(now) === "day" ? "today.shiftDay" : "today.shiftNight")}</span>
          <h1>{formatClock(now, locale).weekday}</h1>
          <p className="today-meta">{who}</p>
          <div className="button-row">
            <button className="primary" onClick={() => navigate("/sheet")}>{due?.length ? t("today.nextCheck", { slot: due[0].slot }) : t("today.openSheet")}</button>
            {due && <span className="muted small-text">{due.length ? t("today.checksDue", { n: due.length }) : t("today.allChecksIn")}</span>}
          </div>
        </header>
        <aside className="duty-card">
          <h2>{t("today.onDuty")}</h2>
          <DutyList lodgeIds={[lodgeId]} posts={posts} loading={dutyLoading} />
        </aside>
      </div>
      <div className="home-blocks">
        <AttentionStrip lodgeIds={alertIds} showHouse={both} />
        <NoticeBoard lodgeId={both ? undefined : lodgeId} readOnly={preview} />
        <QuickActions />
        <WelfareCard ruler={ruler} />
        <div className="home-pair">
          <ShiftTasksCard lodgeId={lodgeId} now={now} />
          <PresenceCard stats={stats} failed={failed} />
        </div>
        <PresenceAlertCard lodgeIds={alertIds} />
        <Fold id="house" title={t("home.houseSummary")}
          summary={stats ? t("home.summaryLine", { ...houseNumbers(stats), away: stats.absences_now, maintenance: maintenance ?? 0 }) : failed ? t("home.statsFailed") : t("app.loading")}>
          {preview ? stats && <HouseCard stats={stats} name={lodge} /> : <HomeDashboard />}
          <Beds lodgeId={lodgeId} />
        </Fold>
      </div>
    </>
  );
}

function Beds({ lodgeId }: { lodgeId: string }) {
  const { lodges } = useAuth();
  const { beds } = useOccupancy(lodgeId);
  const lodge = lodges.find((l) => l.id === lodgeId);
  return lodge ? <div className="home-beds"><BedBoard lodge={lodge} beds={beds} /></div> : null;
}
