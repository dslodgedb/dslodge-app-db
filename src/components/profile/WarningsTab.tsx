import { useI18n } from "@/i18n";
import { formatDateTime } from "@/lib/time";
import { WARNING_LABEL } from "@/components/WarningDialog";
import { Failed, Loading } from "./LoadState";
import type { Loaded, ProfileWarning, StayEpisode } from "./types";

export function WarningsTab({ warnings, current, onRetry, onRecord }: { warnings: Loaded<ProfileWarning>; current: StayEpisode | null; onRetry: () => void; onRecord?: () => void }) {
  const { t, locale } = useI18n();
  if (warnings === null) return <Failed text={t("profile.warningsFailed")} onRetry={onRetry} />;
  if (!warnings) return <Loading />;
  const beds = new Set(current?.beds.map((b) => b.id));
  const groups = [
    ...(current ? [{ title: t("profile.thisStay"), list: warnings.filter((w) => beds.has(w.stay_id)), always: true }] : []),
    { title: t("profile.earlierStays"), list: warnings.filter((w) => !beds.has(w.stay_id)), always: !current },
  ];
  return (
    <>
      {onRecord && <div className="profile-tab-actions"><button type="button" onClick={onRecord}>{t("warnings.record")}</button></div>}
      {groups.filter((g) => g.always || g.list.length).map((g) => (
        <section key={g.title} className="profile-group">
          <h2 className="section-title">{g.title}</h2>
          {g.list.length === 0 ? <p className="muted">{t("warnings.empty")}</p> : (
            <ul className="profile-events">
              {g.list.map((w) => (
                <li key={w.id} className="profile-event">
                  <div>
                    <p className="profile-event-head">
                      <span className={`tag ${w.type === "final_warning" && w.active ? "tag-danger" : w.active ? "tag-warn" : ""}`}>{t(WARNING_LABEL[w.type])}</span>
                      <time className="muted">{formatDateTime(w.issued_at, locale)}</time>
                      {!w.active && <span className="muted">{t("warnings.inactive")}</span>}
                    </p>
                    {w.note && <p className="profile-event-text">{w.note}</p>}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
      ))}
    </>
  );
}
