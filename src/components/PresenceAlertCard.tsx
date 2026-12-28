import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { useAuth } from "@/auth/AuthProvider";
import { useActiveLodge } from "@/lib/activeLodge";
import { useI18n } from "@/i18n";
import { supabase } from "@/lib/supabase";
import { isAfterPresenceAlert } from "@/lib/presence";
import { residentName } from "@/lib/types";

type Alert = {
  complete: boolean;
  pending_slots: string[];
  without_evidence: { stay_id: string; resident_id: string; first_name: string; last_name: string; room_kind: "room" | "apartment"; room_code: string; bed_number: number; bed_label: string }[];
};

/** Aviso das 18h30 (s.5): quem ainda não tem evidência no dia. Não registra nada. */
export function PresenceAlertCard({ lodgeId }: { lodgeId?: string } = {}) {
  const { t } = useI18n();
  const { lodges, post, isManagement, serverOffsetMs } = useAuth();
  const now = new Date(Date.now() + serverOffsetMs);
  const visible = isAfterPresenceAlert(now);
  const { activeId } = useActiveLodge();
  // Só a gestão vê as duas casas; equipe e contas de casa veem apenas a sua (posto de escritório ou casa ativa).
  const ownId = post?.function === "office" && post.lodge_id ? post.lodge_id : activeId || lodges[0]?.id;
  const lodgeIds = lodgeId ? [lodgeId] : isManagement ? lodges.map((l) => l.id) : ownId ? [ownId] : [];
  const [alerts, setAlerts] = useState<Record<string, Alert>>({});

  useEffect(() => {
    if (!visible) return;
    for (const id of lodgeIds) {
      void supabase.rpc("presence_alert", { p_lodge: id }).then(({ data }) => {
        if (data) setAlerts((a) => ({ ...a, [id]: data as Alert }));
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, lodgeIds.join(",")]);

  if (!visible) return null;

  return (
    <article className="bento-tile tile-alert span-6">
      <span className="eyebrow">{t("noShows.alertTitle")}</span>
      <p className="hint">{t("noShows.alertHint")} <Link to="/sheet?view=seen">{t("noShows.openSeen")} →</Link></p>
      <div className="alert-columns">
      {lodgeIds.map((id) => {
        const a = alerts[id];
        const lodge = lodges.find((l) => l.id === id);
        if (!a) return null;
        return (
          <div key={id}>
            <strong>{lodge?.short_name}</strong>
            {!a.complete && <p className="warn-text small-text">{t("noShows.alertIncomplete", { slots: a.pending_slots.join(", ") })}</p>}
            {a.without_evidence.length === 0 ? (
              <p className="muted">{t("noShows.alertNone")}</p>
            ) : (
              <ul className="plain-list">
                {a.without_evidence.map((r) => (
                  <li key={r.stay_id}>
                    <span className="room-cell">{r.bed_label}</span> —{" "}
                    <Link to={`/residents/${r.resident_id}`}>{residentName(r)}</Link>
                  </li>
                ))}
              </ul>
            )}
          </div>
        );
      })}
      </div>
    </article>
  );
}
