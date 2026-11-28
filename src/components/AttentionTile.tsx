import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { useAuth } from "@/auth/AuthProvider";
import { useI18n } from "@/i18n";
import { supabase } from "@/lib/supabase";
import { ReportCodeLink } from "./ReportCodeLink";

type Item = { key: string; text: string; code: string; to: string };

/** Pontos de atenção em vermelho: Warning com código não confirmado e geladeira fora da faixa ainda sem resposta. */
export function AttentionTile() {
  const { t } = useI18n();
  const { lodges } = useAuth();
  const [items, setItems] = useState<Item[]>([]);
  const ids = lodges.map((l) => l.id).join(",");

  useEffect(() => {
    let alive = true;
    (async () => {
      const out: Item[] = [];
      for (const l of lodges) {
        try {
          const { data } = await supabase.rpc("attention_items", { p_lodge: l.id });
          const a = (data ?? {}) as {
            unconfirmed_warnings?: { warning_id: string; resident_id: string; resident_name: string; report_code: string }[];
            fridge_alerts?: { reading_id: string; fridge_name: string; temperature: number; report_code: string }[];
          };
          for (const w of a.unconfirmed_warnings ?? []) {
            out.push({ key: `w-${w.warning_id}`, text: `${l.short_name} · ${t("report.unconfirmed")}: ${w.resident_name}`, code: w.report_code, to: "/warnings" });
          }
          for (const f of a.fridge_alerts ?? []) {
            out.push({ key: `f-${f.reading_id}`, text: `${l.short_name} · ${t("report.fridgeOut")}: ${f.fridge_name} ${f.temperature}°C`, code: f.report_code, to: "/fridge" });
          }
        } catch {
          /* sem permissão ou sem rede: o bloco simplesmente não aparece */
        }
      }
      if (alive) setItems(out);
    })();
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ids, t]);

  if (items.length === 0) return null;
  return (
    <article className="bento-tile span-6 tile-attention" aria-label={t("report.attention")}>
      <span className="eyebrow">{t("report.attention")}</span>
      <ul className="pending-list attention-list">
        {items.map((i) => (
          <li key={i.key} className="attention-item">
            <Link to={i.to}><span className="pending-label">{i.text}</span></Link>
            <ReportCodeLink code={i.code} />
          </li>
        ))}
      </ul>
    </article>
  );
}
