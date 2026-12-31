import { useState } from "react";
import { Link } from "react-router-dom";
import { AlertTriangle, ChevronRight } from "lucide-react";
import { useAuth } from "@/auth/AuthProvider";
import { useI18n } from "@/i18n";
import type { useAttention } from "@/lib/useAttention";
import { ReportCodeLink } from "../ReportCodeLink";

const FIRST = 3; // do que não é urgente; os urgentes aparecem todos

/** Alertas da casa: `urgent` é a faixa do alto, que também diz qual casa não pôde ser verificada; `rest` vai mais abaixo. */
export function AttentionStrip({ items: found, failed: broken, showHouse, only }: Pick<ReturnType<typeof useAttention>, "items" | "failed"> & { showHouse: boolean; only: "urgent" | "rest" }) {
  const { t } = useI18n();
  const { lodges } = useAuth();
  const [all, setAll] = useState(false);
  const urgent = only === "urgent";
  const items = found.filter((i) => i.urgent === urgent), failed = urgent ? broken : [];
  const shown = urgent ? items.length : FIRST;
  const name = (id: string) => lodges.find((l) => l.id === id)?.short_name ?? "";
  if (items.length === 0 && failed.length === 0) return null;
  return (
    <section className={`attention-strip${urgent ? " is-now" : ""}`} aria-label={t(urgent ? "home.attentionNow" : "home.otherAlerts")}>
      {items.length > 0 && (
        <ul>
          {(all ? items : items.slice(0, shown)).map((i) => (
            <li key={i.key} className={i.urgent ? "is-urgent" : undefined}>
              <Link to={i.to}>
                <AlertTriangle size={16} aria-hidden="true" />
                {showHouse && <strong>{name(i.lodgeId)}</strong>}
                <span className="attention-text">{i.text}</span>
                <ChevronRight size={16} aria-hidden="true" />
              </Link>
              <ReportCodeLink code={i.code} />
            </li>
          ))}
        </ul>
      )}
      {items.length > shown && (
        <button type="button" className="small" aria-expanded={all} onClick={() => setAll(!all)}>{all ? t("home.showFewer") : t("home.showAll", { n: items.length })}</button>
      )}
      {failed.map((id) => <p key={id} className="attention-failed" role="status">{t("home.houseFailed", { house: name(id) })}</p>)}
    </section>
  );
}
