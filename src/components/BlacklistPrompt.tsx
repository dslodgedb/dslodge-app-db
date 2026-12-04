import { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { useAuth } from "@/auth/AuthProvider";
import { useI18n } from "@/i18n";
import { blacklistDate } from "@/lib/blacklist";
import { reportHref } from "@/lib/reportCode";
import { supabase } from "@/lib/supabase";
import type { NotificationRow } from "@/lib/services";
import { Dialog } from "./Dialog";

const CHECK_EVERY_MS = 60_000;

/** Pop-up para a gestão: alguém entrou no Blacklist. Não há aprovação; é só ciência, com o link do report. */
export function BlacklistPrompt() {
  const { t, locale } = useI18n();
  const { isManagement, lodges } = useAuth();
  const [items, setItems] = useState<NotificationRow[]>([]);
  const seen = useRef(new Set<number>());

  const check = useCallback(async () => {
    try {
      const { data } = await supabase.rpc("my_notifications", { p_limit: 50 });
      const fresh = ((data ?? []) as NotificationRow[]).filter((n) => n.kind === "blacklist_recorded" && !n.read && !seen.current.has(n.id));
      setItems(fresh.reverse());
    } catch {
      /* sem rede: tenta de novo no próximo ciclo */
    }
  }, []);

  useEffect(() => {
    if (!isManagement) return;
    void check();
    const id = window.setInterval(() => void check(), CHECK_EVERY_MS);
    return () => window.clearInterval(id);
  }, [isManagement, check]);

  if (!isManagement || items.length === 0) return null;
  const lodgeName = (id: string | null) => lodges.find((l) => l.id === id)?.short_name ?? "";
  const ack = (list: NotificationRow[]) => {
    for (const n of list) {
      seen.current.add(n.id);
      void supabase.rpc("mark_notification_read", { p_id: n.id });
    }
    setItems([]);
  };
  return (
    <Dialog
      title={t("blacklist.popupTitle")}
      onClose={() => ack(items)}
      footer={<button type="button" className="primary" onClick={() => ack(items)}>{t("blacklist.dismiss")}</button>}
    >
      <p>{t("blacklist.popupIntro")}</p>
      <ul className="due-list">
        {items.map((n) => {
          const p = n.payload as { name?: string; report_code?: string; valid_until?: string };
          return (
            <li key={n.id}>
              <strong>{t("blacklist.popupItem", { name: p.name ?? "", lodge: lodgeName(n.lodge_id), date: blacklistDate(p.valid_until ?? "", locale) })}</strong>
              {p.report_code && (
                <Link className="button-link" to={reportHref(p.report_code)} onClick={() => ack([n])}>
                  {t("blacklist.openReport", { code: p.report_code })}
                </Link>
              )}
            </li>
          );
        })}
      </ul>
    </Dialog>
  );
}
