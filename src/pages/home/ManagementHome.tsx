import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useAuth } from "@/auth/AuthProvider";
import { useI18n } from "@/i18n";
import { AttentionStrip } from "@/components/home/AttentionStrip";
import { DutyList } from "@/components/home/DutyList";
import { Fold } from "@/components/home/Fold";
import { BedBoard } from "@/components/BedBoard";
import { HomeDashboard } from "@/components/HomeDashboard";
import { QuickActions } from "@/components/HomeQuickBar";
import { NoticeBoard } from "@/components/NoticeBoard";
import { PresenceAlertCard } from "@/components/PresenceAlertCard";
import { ShiftRuler } from "@/components/ShiftRuler";
import { Tabs } from "@/components/Tabs";
import { useActiveLodge } from "@/lib/activeLodge";
import { formatCivilDate, formatClock, operationalDay, shiftOf } from "@/lib/time";
import { useOccupancy } from "@/lib/useOccupancy";
import { useOnDuty } from "@/lib/useOnDuty";
import { useServerNow } from "@/lib/useRulerTicks";
import { HouseHome } from "./HouseHome";

const ALL = "all";

/** Home do Admin: as duas casas, ou uma delas como a equipe vê. A casa escolhida é a mesma do seletor do topo. */
export function ManagementHome() {
  const { t } = useI18n();
  const { lodges } = useAuth();
  const { activeId, setActiveId } = useActiveLodge();
  const [house, setHouse] = useState(false);
  const value = house && activeId ? activeId : ALL;
  const choose = (v: string) => { setHouse(v !== ALL); if (v !== ALL) setActiveId(v); };
  return (
    <>
      {value === ALL ? <NoticeBoard key="board" /> : <NoticeBoard key="board" lodgeId={value} readOnly />}
      <Tabs label={t("home.view")} value={value} onChange={choose} items={[{ value: ALL, label: t("home.management") }, ...lodges.map((l) => ({ value: l.id, label: l.short_name }))]} />
      {value === ALL ? <Overview onOpen={choose} /> : (
        <>
          <p className="home-preview"><strong>{t("home.viewAsHouse")}</strong> <span>{t("home.viewAsHint", { house: lodges.find((l) => l.id === value)?.short_name ?? "" })}</span></p>
          <HouseHome key={value} lodgeId={value} preview />
        </>
      )}
    </>
  );
}

function Overview({ onOpen }: { onOpen: (lodgeId: string) => void }) {
  const { t, locale } = useI18n();
  const { lodges } = useAuth();
  const navigate = useNavigate();
  const now = useServerNow();
  const { posts, loading } = useOnDuty();
  const ids = lodges.map((l) => l.id);
  return (
    <>
      <div className="today-top is-single">
        <header className="today-head">
          <span className="eyebrow">{t("today.operationalDay", { date: formatCivilDate(operationalDay(now), locale) })} · {t(shiftOf(now) === "day" ? "today.shiftDay" : "today.shiftNight")}</span>
          <h1>{formatClock(now, locale).weekday}</h1>
          <div className="button-row">
            <button className="primary" onClick={() => navigate("/no-shows")}>{t("nav.noShows")}</button>
            <span className="muted small-text">{t("today.managementHint")}</span>
          </div>
        </header>
      </div>
      <div className="home-blocks">
        <AttentionStrip lodgeIds={ids} showHouse quietText={t("home.nothingNeeded")} />
        <HomeDashboard part="houses" onOpenHouse={onOpen} />
        <ShiftRuler lodgeIds={ids} />
        <PresenceAlertCard />
        <QuickActions />
        <section className="card home-card">
          <h2>{t("home.staffing")}</h2>
          <DutyList lodgeIds={ids} posts={posts} loading={loading} />
          <p className="home-links">
            <Link className="home-link" to="/rota">{t("nav.rota")}</Link>
            <Link className="home-link" to="/hours">{t("nav.hours")}</Link>
            <Link className="home-link" to="/vacations">{t("nav.vacations")}</Link>
          </p>
        </section>
        <Fold id="analytics" title={t("home.analytics")} summary={t("home.analyticsHint")}>
          <HomeDashboard part="charts" />
          <Boards />
        </Fold>
      </div>
    </>
  );
}

function Boards() {
  const { lodges } = useAuth();
  const { beds } = useOccupancy();
  return <div className="board-grid home-beds">{lodges.map((l) => <BedBoard key={l.id} lodge={l} beds={beds.filter((b) => b.lodge_id === l.id)} />)}</div>;
}
