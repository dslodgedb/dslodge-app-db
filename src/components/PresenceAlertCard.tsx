import { useCallback, useState } from "react";
import { Link } from "react-router-dom";
import { useAuth } from "@/auth/AuthProvider";
import { useActiveLodge } from "@/lib/activeLodge";
import { useI18n } from "@/i18n";
import { supabase } from "@/lib/supabase";
import { isAfterPresenceAlert } from "@/lib/presence";
import { operationalDay } from "@/lib/time";
import { residentName } from "@/lib/types";
import { useLatestRequest } from "@/lib/useLatestRequest";
import { useRefresh } from "@/lib/useRefresh";
import { useServerNow } from "@/lib/useRulerTicks";

type Alert = {
  complete: boolean;
  pending_slots: string[];
  without_evidence: { stay_id: string; resident_id: string; first_name: string; last_name: string; room_kind: "room" | "apartment"; room_code: string; bed_number: number; bed_label: string }[];
};

/** Aviso das 18h30 (s.5): quem ainda não tem evidência no dia. Não registra nada. */
export function PresenceAlertCard({ lodgeIds: only }: { lodgeIds?: string[] } = {}) {
  const { t } = useI18n();
  const { lodges, post, isManagement } = useAuth();
  const now = useServerNow();
  const visible = isAfterPresenceAlert(now);
  const { activeId } = useActiveLodge();
  // Só a gestão vê as duas casas; equipe e contas de casa veem apenas a sua (posto de escritório ou casa ativa).
  const ownId = post?.function === "office" && post.lodge_id ? post.lodge_id : activeId || lodges[0]?.id;
  const lodgeIds = only ?? (isManagement ? lodges.map((l) => l.id) : ownId ? [ownId] : []);
  const key = `${operationalDay(now)}|${lodgeIds.join(",")}`;
  const latest = useLatestRequest();
  const [state, setState] = useState<{ key: string; alerts: Record<string, Alert>; failed: string[] } | null>(null);

  const load = useCallback(() => {
    if (!visible) return;
    const isLatest = latest();
    const ids = key.split("|")[1].split(",").filter(Boolean);
    void Promise.allSettled(ids.map(async (id) => {
      const { data, error } = await supabase.rpc("presence_alert", { p_lodge: id });
      if (error || !data) throw error ?? new Error("no_data");
      return data as Alert;
    })).then((results) => {
      if (!isLatest()) return;
      setState((before) => {
        const alerts = before?.key === key ? { ...before.alerts } : {};
        results.forEach((r, i) => { if (r.status === "fulfilled") alerts[ids[i]] = r.value; });
        return { key, alerts, failed: ids.filter((_, i) => results[i].status === "rejected") };
      });
    });
  }, [visible, key, latest]);
  useRefresh(load);
  const mine = state?.key === key ? state : null;

  if (!visible) return null;

  return (
    <article className="bento-tile tile-alert span-6">
      <span className="eyebrow">{t("noShows.alertTitle")}</span>
      <p className="hint">{t("noShows.alertHint")} <Link to="/sheet?view=seen">{t("noShows.openSeen")} →</Link></p>
      <div className="alert-columns">
      {lodgeIds.map((id) => {
        const a = mine?.alerts[id];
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
      {mine?.failed.map((id) => <p key={id} className="warn-text small-text" role="status">{t("home.houseFailed", { house: lodges.find((l) => l.id === id)?.short_name ?? "" })}</p>)}
    </article>
  );
}
