import { useState } from "react";
import { Link } from "react-router-dom";
import { AlertTriangle, ChevronRight, CircleCheck } from "lucide-react";
import { useAuth } from "@/auth/AuthProvider";
import { useI18n } from "@/i18n";
import { useAttention } from "@/lib/useAttention";
import { ReportCodeLink } from "../ReportCodeLink";

const FIRST = 3; // os urgentes aparecem sempre, mesmo que passem disto

/** Faixa curta no alto da Home. Só diz que está tudo certo quando todas as casas foram verificadas. */
export function AttentionStrip({ lodgeIds, showHouse, quietText }: { lodgeIds: string[]; showHouse: boolean; quietText?: string }) {
  const { t } = useI18n();
  const { lodges } = useAuth();
  const { items, failed, loading } = useAttention(lodgeIds, showHouse);
  const [all, setAll] = useState(false);
  const shown = Math.max(FIRST, items.filter((i) => i.urgent).length);
  const name = (id: string) => lodges.find((l) => l.id === id)?.short_name ?? "";
  if (loading) return null;
  if (items.length === 0 && failed.length === 0) {
    return quietText ? <p className="attention-strip is-quiet"><CircleCheck size={16} aria-hidden="true" />{quietText}</p> : null;
  }
  return (
    <section className="attention-strip" aria-label={t("report.attention")}>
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
