import { LoadFailed } from "@/components/LoadFailed";
import { useCallback, useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { useI18n } from "@/i18n";
import { supabase } from "@/lib/supabase";
import { formatEUR } from "@/lib/management";
import { formatCivilDate } from "@/lib/time";
import { orderRows, orderTotals, type ExportItem, type ExportLine } from "@/lib/purchaseExport";

/** Lista de compras para imprimir ou salvar em PDF: só o que vai ao carrinho, em caixas para marcar. */
export function PurchasesPrint() {
  const { t, locale } = useI18n();
  const [params] = useSearchParams();
  const orderId = params.get("order") ?? "";
  const [date, setDate] = useState("");
  const [code, setCode] = useState("");
  const [items, setItems] = useState<ExportItem[]>([]);
  const [lines, setLines] = useState<ExportLine[] | null>(null);
  const [failed, setFailed] = useState(false);
  const load = useCallback(async () => {
      setFailed(false);
      const [{ data: it, error: e1 }, { data: ord, error: e2 }, { data: ln, error: e3 }] = await Promise.all([
        supabase.from("shop_items").select("id, sort_order, category, name").eq("active", true).order("sort_order"),
        supabase.from("shop_orders").select("delivery_date, order_code").eq("id", orderId),
        supabase.from("shop_order_lines").select("item_id, standard_qty, final_qty, unit_price").eq("order_id", orderId),
      ]);
      if (e1 || e2 || e3) return setFailed(true);
      setItems((it ?? []) as ExportItem[]);
      const o = ((ord ?? []) as { delivery_date: string; order_code: string }[])[0];
      setDate(o?.delivery_date ?? "");
      setCode(o?.order_code ?? "");
      setLines((ln ?? []) as ExportLine[]);
  }, [orderId]);
  useEffect(() => { if (orderId) void load(); }, [orderId, load]);
  useEffect(() => {
    if (lines === null) return;
    const h = window.setTimeout(() => window.print?.(), 400);
    return () => window.clearTimeout(h);
  }, [lines]);
  if (!orderId) return null;
  if (failed) return <LoadFailed onRetry={() => void load()} />;
  const rows = orderRows(items, lines ?? []);
  const totals = orderTotals(rows);
  return (
    <div className="print-sheet">
      <header className="print-header"><div><h1>{t("purchases.printTitle", { date: date ? formatCivilDate(date, locale) : "" })}</h1>{code && <p className="mono">{code}</p>}</div></header>
      <p className="print-note">{t("purchases.printNote")}</p>
      <table className="print-table">
        <thead><tr><th /><th>{t("purchases.category")}</th><th>{t("purchases.product")}</th><th>{t("purchases.finalQty")}</th><th>{t("purchases.unitPrice")}</th><th>{t("purchases.subtotal")}</th></tr></thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.name}>
              <td className="print-box" />
              <td>{r.category}</td>
              <td><strong>{r.name}</strong></td>
              <td>{r.qty}</td>
              <td>{r.price === null ? "—" : formatEUR(r.price, locale)}</td>
              <td>{r.subtotal === null ? "—" : formatEUR(r.subtotal, locale)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p><strong>{t("purchases.printTotal")}: {formatEUR(totals.total, locale)}</strong> · {t("purchases.itemsToBuy")}: {totals.products}{totals.missingPrice > 0 ? ` · ${t("purchases.missingPrice", { n: totals.missingPrice })}` : ""}</p>
    </div>
  );
}
