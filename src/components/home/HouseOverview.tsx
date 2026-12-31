import { ArrowRight, BedDouble, SquareCheck, Users, type LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import { useAuth } from "@/auth/AuthProvider";
import { useI18n } from "@/i18n";
import { houseOf } from "@/lib/activeLodge";
import { staffName, type Lodge } from "@/lib/types";
import { useHouseStats } from "@/lib/useHouseStats";
import type { OnDutyPost } from "@/lib/useOnDuty";

type Duty = { posts: OnDutyPost[]; loading: boolean; failed?: boolean };

/** As casas lado a lado: quem está, camas ocupadas e tarefas. Cada casa carrega sozinha, então a falha de uma não apaga a outra. */
export function HouseOverview({ lodgeIds, duty, onOpen }: { lodgeIds: string[]; duty: Duty; onOpen: (lodgeId: string) => void }) {
  const { t } = useI18n();
  const { lodges } = useAuth();
  return (
    <section className="house-overview">
      <h2>{t("home.houseOverview")}</h2>
      <div className="house-overview-grid">
        {lodges.filter((l) => lodgeIds.includes(l.id)).map((l) => <House key={l.id} lodge={l} duty={duty} onOpen={() => onOpen(l.id)} />)}
      </div>
    </section>
  );
}

function House({ lodge, duty, onOpen }: { lodge: Lodge; duty: Duty; onOpen: () => void }) {
  const { t } = useI18n();
  const { stats, tasks, failed } = useHouseStats(lodge.id);
  const office = duty.posts.filter((p) => p.function === "office" && p.lodge_id === lodge.id).map((p) => staffName(p.staff));
  const float = duty.posts.filter((p) => p.function === "float").map((p) => `${staffName(p.staff)} (${t("post.float")})`);
  const names = [...office, ...float].join(", ");
  const row = (Icon: LucideIcon, label: string, value: ReactNode) => <div><dt><Icon size={16} aria-hidden="true" />{label}</dt><dd>{value}</dd></div>;
  const wait = <span className="muted">{t("app.loading")}</span>;
  return (
    <article className="card house-row" data-house={houseOf(lodge)} aria-label={lodge.name}>
      <h3><span className="house-dot" aria-hidden="true" />{lodge.name}</h3>
      {failed && <p className="attention-failed" role="status">{t("home.houseFailed", { house: lodge.short_name })}</p>}
      <dl>
        {row(Users, t("home.onDuty"), duty.loading ? wait : names || <span className="warn-text">{t(duty.failed ? "today.dutyUnknown" : "today.nobody")}</span>)}
        {(stats || !failed) && row(BedDouble, t("home.occupiedBeds"), stats ? `${stats.occupied} / ${stats.beds_total}` : wait)}
        {(stats || !failed) && row(SquareCheck, t("home.pendingTasks"), tasks ?? wait)}
      </dl>
      <button type="button" className="notice-link" aria-label={`${t("home.viewHouse")}: ${lodge.name}`} onClick={onOpen}>{t("home.viewHouse")}<ArrowRight size={16} aria-hidden="true" /></button>
    </article>
  );
}
