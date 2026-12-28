import { useAuth } from "@/auth/AuthProvider";
import { useI18n } from "@/i18n";
import { formatTime } from "@/lib/time";
import { staffName } from "@/lib/types";
import type { OnDutyPost } from "@/lib/useOnDuty";

/** Quem está no Office de cada casa e no Float agora. Enquanto carrega, não diz que não há ninguém. */
export function DutyList({ lodgeIds, posts, loading }: { lodgeIds: string[]; posts: OnDutyPost[]; loading: boolean }) {
  const { t, locale } = useI18n();
  const { lodges } = useAuth();
  const rows = [
    ...lodges.filter((l) => lodgeIds.includes(l.id)).map((l) => ({ key: l.id, role: t("today.officeOf", { lodge: l.short_name }), post: posts.find((p) => p.function === "office" && p.lodge_id === l.id) })),
    { key: "float", role: t("today.floatRole"), post: posts.find((p) => p.function === "float") },
  ];
  return (
    <ul className="duty-list">
      {rows.map(({ key, role, post }) => (
        <li key={key}>
          <span>
            <span className="duty-role">{role}</span><br />
            {loading ? <span className="muted">{t("app.loading")}</span>
              : post ? <span className="duty-name"><i className="live-dot" aria-hidden="true" />{staffName(post.staff)}</span>
              : <span className="warn-text">{t("today.nobody")}</span>}
          </span>
          {!loading && post && <span className="duty-since">{t("today.since", { time: formatTime(post.started_at, locale) })}</span>}
        </li>
      ))}
    </ul>
  );
}
