import { useState } from "react";
import { Link } from "react-router-dom";
import { CircleCheck } from "lucide-react";
import { useAuth } from "@/auth/AuthProvider";
import { useI18n } from "@/i18n";
import { houseOf } from "@/lib/activeLodge";
import type { useAttention } from "@/lib/useAttention";
import { ReportCodeLink } from "../ReportCodeLink";

const FIRST = 5; // os urgentes aparecem sempre, mesmo que passem disto

/** O que pede ação nas casas, em tabela; no celular cada linha vira um bloco. Só diz que está tudo certo quando nenhuma casa falhou. */
export function AttentionTable({ items, failed }: Pick<ReturnType<typeof useAttention>, "items" | "failed">) {
  const { t } = useI18n();
  const { lodges } = useAuth();
  const [all, setAll] = useState(false);
  const house = (id: string) => lodges.find((l) => l.id === id);
  const shown = Math.max(FIRST, items.filter((i) => i.urgent).length);
  return (
    <section className="needs-attention">
      <h2>{t("report.attention")}</h2>
      {items.length === 0 && failed.length === 0 && <p className="card attention-quiet"><CircleCheck size={16} aria-hidden="true" />{t("home.nothingNeeded")}</p>}
      {items.length > 0 && (
        <div className="card attention-card">
          <table className="attention-table" role="table">
            <thead role="rowgroup"><tr role="row">{(["house", "issue", "due", "action"] as const).map((k) => <th key={k} scope="col" role="columnheader">{t(`home.col_${k}`)}</th>)}</tr></thead>
            <tbody role="rowgroup">
              {(all ? items : items.slice(0, shown)).map((i) => (
                <tr key={i.key} role="row" className={i.urgent ? "is-urgent" : undefined}>
                  <td role="cell" className="at-house" data-house={houseOf(house(i.lodgeId))}><span className="house-dot" aria-hidden="true" />{house(i.lodgeId)?.name}</td>
                  <td role="cell" className="at-issue">{i.text}{i.code && <> <ReportCodeLink code={i.code} /></>}</td>
                  <td role="cell" className={i.due ? "at-due danger-text" : "at-due"}>{i.due ? t(`home.due_${i.due}`) : <><span aria-hidden="true">—</span><span className="sr-only">{t("home.noDeadline")}</span></>}</td>
                  <td role="cell" className="at-action"><Link className="button-link small" to={i.to} aria-label={`${t("home.review")}: ${house(i.lodgeId)?.name}, ${i.text}`}>{t("home.review")}</Link></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {items.length > shown && <button type="button" className="notice-link" aria-expanded={all} onClick={() => setAll(!all)}>{all ? t("home.showFewer") : t("home.showAll", { n: items.length })}</button>}
      {failed.map((id) => <p key={id} className="attention-failed" role="status">{t("home.houseFailed", { house: house(id)?.short_name ?? "" })}</p>)}
    </section>
  );
}
