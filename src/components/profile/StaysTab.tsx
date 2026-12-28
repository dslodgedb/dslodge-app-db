import { Fragment, useState } from "react";
import { ChevronDown, ChevronRight } from "lucide-react";
import { useI18n } from "@/i18n";
import { roomLabel } from "@/lib/rooms";
import { formatDateTime } from "@/lib/time";
import type { StayEpisode } from "./types";

/** Uma linha por estadia; aberta, mostra cada cama e o período nela. */
export function StaysTab({ episodes, houseName }: { episodes: StayEpisode[]; houseName: (id: string) => string }) {
  const { t, locale } = useI18n();
  const [closed, setClosed] = useState<Set<string>>(new Set());
  const toggle = (id: string) => setClosed((s) => { const n = new Set(s); if (!n.delete(id)) n.add(id); return n; });
  const status = (e: StayEpisode) => {
    const last = e.beds[0];
    if (last.status === "active") return t("residents.stayActive");
    if (last.status === "out_pending") return t("residents.stayOutPending");
    return `${t("residents.endReasonOut")}${last.out_reason ? ` — ${last.out_reason}` : ""}`;
  };
  return (
    <table className="table table-cards profile-stays">
      <thead>
        <tr><th>{t("profile.beds")}</th><th>{t("residents.lodge")}</th><th>{t("residents.admitted")}</th><th>{t("residents.ended")}</th><th>{t("residents.filterStatus")}</th></tr>
      </thead>
      <tbody>
        {episodes.map((e) => {
          const isOpen = !closed.has(e.id);
          return (
            <Fragment key={e.id}>
              <tr>
                <td><button type="button" className="ghost profile-toggle" aria-expanded={isOpen} onClick={() => toggle(e.id)}>{isOpen ? <ChevronDown size={16} aria-hidden="true" /> : <ChevronRight size={16} aria-hidden="true" />}{e.beds.length === 1 ? t("profile.oneBed") : t("profile.nBeds", { n: e.beds.length })}</button></td>
                <td className="cell-main">{houseName(e.beds[0].lodge_id)}</td>
                <td data-label={t("residents.admitted")}>{formatDateTime(e.since, locale)}</td>
                <td data-label={t("residents.ended")}>{e.endedAt ? formatDateTime(e.endedAt, locale) : "—"}</td>
                <td>{status(e)}</td>
              </tr>
              {isOpen && (
                <tr className="profile-beds">
                  <td colSpan={5}>
                    <ul className="plain-list">
                      {e.beds.map((b) => (
                        <li key={b.id}>
                          <strong className="room-highlight">{b.bed_label}</strong>
                          <span>{roomLabel(t, b.room_kind, b.room_code)}{b.lodge_id !== e.beds[0].lodge_id ? ` · ${houseName(b.lodge_id)}` : ""}</span>
                          <span className="muted">{formatDateTime(b.admitted_at, locale)} – {b.ended_at ? formatDateTime(b.ended_at, locale) : t("profile.today")}</span>
                        </li>
                      ))}
                    </ul>
                  </td>
                </tr>
              )}
            </Fragment>
          );
        })}
      </tbody>
    </table>
  );
}
