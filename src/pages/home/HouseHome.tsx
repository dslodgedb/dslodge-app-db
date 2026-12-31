import { useAuth } from "@/auth/AuthProvider";
import { useI18n } from "@/i18n";
import { AttentionStrip } from "@/components/home/AttentionStrip";
import { Fold } from "@/components/home/Fold";
import { HouseCard } from "@/components/home/HouseCard";
import { PresenceCard } from "@/components/home/PresenceCard";
import { RecentEntries } from "@/components/home/RecentEntries";
import { ShiftHeader } from "@/components/home/ShiftHeader";
import { ShiftTasksCard } from "@/components/home/ShiftTasksCard";
import { WelfareCard } from "@/components/home/WelfareCard";
import { BedBoard } from "@/components/BedBoard";
import { HomeDashboard } from "@/components/HomeDashboard";
import { QuickActions } from "@/components/HomeQuickBar";
import { NoticeBoard } from "@/components/NoticeBoard";
import { PresenceAlertCard } from "@/components/PresenceAlertCard";
import { useAttention } from "@/lib/useAttention";
import { houseNumbers, useHouseStats } from "@/lib/useHouseStats";
import { useOccupancy } from "@/lib/useOccupancy";
import { useOnDuty } from "@/lib/useOnDuty";
import { useRulerTicks } from "@/lib/useRulerTicks";

/** Home do plantão de uma casa. Em `preview` (Admin) mostra o mesmo, sem edição e sem os gráficos, que somam as duas casas.
 * `alertIds`: quem cobre as duas casas (Float, sem posto) recebe alertas e avisos das duas, com os blocos da casa escolhida. */
export function HouseHome({ lodgeId, preview = false, alertIds = [lodgeId] }: { lodgeId: string; preview?: boolean; alertIds?: string[] }) {
  const { t } = useI18n();
  const { lodges } = useAuth();
  const duty = useOnDuty();
  const ruler = useRulerTicks([lodgeId]);
  const { stats, maintenance, failed } = useHouseStats(lodgeId);
  const both = alertIds.length > 1;
  const attention = useAttention(alertIds, both);
  const alerts = { items: attention.items, failed: attention.failed, showHouse: both };
  const lodge = lodges.find((l) => l.id === lodgeId)?.short_name ?? "";
  const rest = attention.items.some((i) => !i.urgent);

  return (
    <>
      <ShiftHeader lodgeId={lodgeId} now={ruler.now} duty={duty} preview={preview} />
      <AttentionStrip {...alerts} only="urgent" />
      <NoticeBoard lodgeId={both ? undefined : lodgeId} readOnly={preview} />
      <div className="home-blocks">
        <WelfareCard ruler={ruler} />
        <div className="home-pair">
          <ShiftTasksCard lodgeId={lodgeId} now={ruler.now} />
          <RecentEntries lodgeId={lodgeId} />
        </div>
        {rest && <div className="other-alerts"><h2>{t("home.otherAlerts")}</h2><AttentionStrip {...alerts} only="rest" /></div>}
        <QuickActions />
        <PresenceCard stats={stats} failed={failed} />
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
