import { useState } from "react";
import { Plus } from "lucide-react";
import { Link } from "react-router-dom";
import { useAuth } from "@/auth/AuthProvider";
import { useI18n } from "@/i18n";
import { AttentionTable } from "@/components/home/AttentionTable";
import { DutyList } from "@/components/home/DutyList";
import { Fold } from "@/components/home/Fold";
import { HouseOverview } from "@/components/home/HouseOverview";
import { BedBoard } from "@/components/BedBoard";
import { HomeDashboard } from "@/components/HomeDashboard";
import { QuickActions } from "@/components/HomeQuickBar";
import { NoticeBoard } from "@/components/NoticeBoard";
import { PresenceAlertCard } from "@/components/PresenceAlertCard";
import { ShiftRuler } from "@/components/ShiftRuler";
import { Skeleton } from "@/components/Skeleton";
import { useActiveLodge } from "@/lib/activeLodge";
import { useAttention } from "@/lib/useAttention";
import { useOccupancy } from "@/lib/useOccupancy";
import { useOnDuty } from "@/lib/useOnDuty";
import { HouseHome } from "./HouseHome";

/** Home do Admin: as duas casas, ou uma delas como a equipe vê. Quem escolhe é o seletor do topo. */
export function ManagementHome() {
  const { t } = useI18n();
  const { lodges } = useAuth();
  const { scope, setScope } = useActiveLodge();
  if (scope === "all") return <Overview onOpen={setScope} />;
  return (
    <>
      <p className="home-preview"><strong>{t("home.viewAsHouse")}</strong> <span>{t("home.viewAsHint", { house: lodges.find((l) => l.id === scope)?.short_name ?? "" })}</span></p>
      <NoticeBoard lodgeId={scope} readOnly />
      <HouseHome key={scope} lodgeId={scope} preview />
    </>
  );
}

function Overview({ onOpen }: { onOpen: (lodgeId: string) => void }) {
  const { t } = useI18n();
  const { lodges } = useAuth();
  const duty = useOnDuty();
  const ids = lodges.map((l) => l.id);
  const { items, failed, loading } = useAttention(ids, true);
  const [notice, setNotice] = useState(0);
  return (
    <>
      <header className="page-title">
        <h1>{t("home.overview")}</h1>
        <button type="button" className="primary" onClick={() => setNotice(notice + 1)}><Plus size={16} aria-hidden="true" />{t("notices.new")}</button>
      </header>
      <NoticeBoard newSignal={notice} />
      <div className="home-blocks is-management">
        <HouseOverview lodgeIds={ids} duty={duty} onOpen={onOpen} />
        {loading ? <section className="needs-attention"><h2>{t("report.attention")}</h2><div className="card"><Skeleton rows={3} label={t("app.loading")} /></div></section> : <AttentionTable items={items} failed={failed} />}
        <ShiftRuler lodgeIds={ids} />
        <PresenceAlertCard />
        <QuickActions />
        <section className="card home-card">
          <h2>{t("home.staffing")}</h2>
          <DutyList lodgeIds={ids} posts={duty.posts} loading={duty.loading} />
          <p className="home-links">
            <Link className="home-link" to="/rota">{t("nav.rota")}</Link>
            <Link className="home-link" to="/hours">{t("nav.hours")}</Link>
            <Link className="home-link" to="/vacations">{t("nav.vacations")}</Link>
          </p>
        </section>
        <Fold id="analytics" title={t("home.analytics")} summary={t("home.analyticsHint")}>
          <HomeDashboard />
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
