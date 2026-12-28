import { useI18n, type MessageKey } from "@/i18n";
import { formatCivilDate } from "@/lib/time";
import { Failed, Loading } from "./LoadState";
import type { Loaded } from "./types";

export type LinenWeek = { week_start: string; bed_label: string; items: string[] };

export function LinenTab({ linen, onRetry }: { linen: Loaded<LinenWeek>; onRetry: () => void }) {
  const { t, locale } = useI18n();
  return (
    <section className="profile-group">
      <h2 className="section-title">{t("linen.historyTitle")}</h2>
      {linen === null ? <Failed text={t("profile.linenFailed")} onRetry={onRetry} /> : !linen ? <Loading /> : linen.length === 0 ? <p className="muted">{t("linen.historyEmpty")}</p> : (
        <ul className="plain-list">
          {linen.map((l) => (
            <li key={`${l.week_start}-${l.bed_label}`}>
              <strong>{formatCivilDate(l.week_start, locale)}</strong> · {l.bed_label}
              <br />
              <span>{l.items.length ? l.items.map((i) => t(`linen.${i}` as MessageKey)).join(", ") : "—"}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
