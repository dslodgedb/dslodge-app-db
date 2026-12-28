import { useId, useState } from "react";
import { ExternalLink } from "lucide-react";
import { useI18n } from "@/i18n";
import { formatEUR } from "@/lib/management";
import { orderTotal, parsePrice, type LineAction } from "@/lib/orderLines";
import type { ShopItem, ShopLine } from "@/pages/Purchases";

type Patch = Partial<Pick<ShopLine, "action" | "delta" | "unit_price">>;

const ACTIONS: { value: LineAction; label: "purchases.buyStandard" | "purchases.buyMore" | "purchases.buyLess" | "purchases.dontBuy" }[] = [
  { value: "standard", label: "purchases.buyStandard" },
  { value: "more", label: "purchases.buyMore" },
  { value: "less", label: "purchases.buyLess" },
  { value: "dont", label: "purchases.dontBuy" },
];

export function ItemPicture({ item }: { item: ShopItem }) {
  return item.image_path ? <img className="shop-img" src={item.image_path} alt="" width={64} height={64} loading="lazy" /> : <span className="shop-img shop-img-empty" aria-hidden="true" />;
}

/** Produtos do pedido, uma linha por produto, agrupados por categoria. No celular cada linha vira um cartão. */
export function OrderTable({ items, lines, readOnly, onSave }: { items: ShopItem[]; lines: ShopLine[]; readOnly: boolean; onSave: (line: ShopLine, patch: Patch) => void }) {
  const { t, locale } = useI18n();
  const byItem = new Map(lines.map((l) => [l.item_id, l]));
  const categories = [...new Set(items.filter((i) => byItem.has(i.id)).map((i) => i.category))];
  return (
    <table className="table table-stack order-table" aria-label={t("purchases.productTable")}>
      <thead>
        <tr>
          <th scope="col">{t("purchases.product")}</th>
          <th scope="col" className="num">{t("purchases.standardShort")}</th>
          <th scope="col">{t("purchases.action")}</th>
          <th scope="col" className="num">{t("purchases.finalQty")}</th>
          <th scope="col">{t("purchases.unitPrice")}</th>
          <th scope="col" className="num">{t("purchases.subtotal")}</th>
        </tr>
      </thead>
      {categories.map((cat) => (
        <tbody key={cat}>
          <tr className="order-cat"><td colSpan={6}><strong>{cat}</strong></td></tr>
          {items.filter((i) => i.category === cat).map((i) => {
            const l = byItem.get(i.id);
            return l && <OrderRow key={l.id} item={i} line={l} readOnly={readOnly} onSave={(p) => onSave(l, p)} />;
          })}
        </tbody>
      ))}
      <tfoot>
        <tr>
          <td colSpan={5} className="num">{t("purchases.printTotal")}</td>
          <td className="num"><strong className="mono">{formatEUR(orderTotal(lines), locale)}</strong></td>
        </tr>
      </tfoot>
    </table>
  );
}

function OrderRow({ item, line, readOnly, onSave }: { item: ShopItem; line: ShopLine; readOnly: boolean; onSave: (p: Patch) => void }) {
  const { t, locale } = useI18n();
  const [delta, setDelta] = useState(String(line.delta || ""));
  const [price, setPrice] = useState(line.unit_price === null ? "" : String(line.unit_price));
  const [badPrice, setBadPrice] = useState(false);
  const id = useId();
  const parsed = parsePrice(price);
  const subtotal = typeof parsed === "number" ? parsed * line.final_qty : null;
  const changes = line.action === "more" || line.action === "less";

  function pick(action: LineAction) {
    const n = action === "more" || action === "less" ? Number(delta) || 1 : 0;
    if (n) setDelta(String(n));
    onSave({ action, delta: n });
  }

  return (
    <tr className={line.final_qty === 0 ? "is-skipped" : undefined}>
      <td role="rowheader">
        <div className="order-product">
          <ItemPicture item={item} />
          <div>
            <strong id={id}>{item.name}</strong>
            {item.tesco_url && <a className="small-text" href={item.tesco_url} target="_blank" rel="noreferrer noopener">Tesco.ie <ExternalLink size={12} aria-hidden="true" /></a>}
          </div>
        </div>
      </td>
      <td className="num mono" data-label={t("purchases.standardShort")}>{line.standard_qty}</td>
      <td>
        {readOnly ? (
          <span>{t(ACTIONS.find((a) => a.value === line.action)!.label)}{changes && ` · ${line.delta}`}</span>
        ) : (
          <div className="shop-actions" role="group" aria-labelledby={id}>
            {ACTIONS.map((a) => (
              <button key={a.value} type="button" className={`chip${line.action === a.value ? " is-on" : ""}`} aria-pressed={line.action === a.value} onClick={() => pick(a.value)}>
                {t(a.label)}
              </button>
            ))}
            {changes && (
              <input className="shop-delta" inputMode="numeric" aria-label={t("purchases.howMany")} aria-describedby={id} value={delta}
                onChange={(e) => setDelta(e.target.value.replace(/\D/g, "").slice(0, 3))}
                onBlur={() => Number(delta) !== line.delta && onSave({ delta: Number(delta) || 0 })} />
            )}
          </div>
        )}
      </td>
      <td className="num" data-label={t("purchases.finalQty")}><strong className="mono">{line.final_qty}</strong></td>
      <td data-label={t("purchases.unitPrice")}>
        {readOnly ? <span className="mono">{line.unit_price === null || line.unit_price === "" ? "—" : formatEUR(Number(line.unit_price), locale)}</span> : (
          <div>
            <input className="order-price" inputMode="decimal" placeholder="—" aria-label={t("purchases.unitPrice")} value={price} aria-invalid={badPrice} aria-describedby={badPrice ? `${id} ${id}-price` : id}
              onChange={(e) => { setPrice(e.target.value); if (parsePrice(e.target.value) !== undefined) setBadPrice(false); }}
              onBlur={() => { setBadPrice(parsed === undefined); if (parsed !== undefined && String(parsed ?? "") !== String(line.unit_price === null ? "" : Number(line.unit_price))) onSave({ unit_price: parsed === null ? null : String(parsed) }); }} />
            {badPrice && <small id={`${id}-price`} className="order-price-error" role="alert">{t("purchases.badPrice")}</small>}
          </div>
        )}
      </td>
      <td className="num mono" data-label={t("purchases.subtotal")}>{subtotal === null ? "—" : formatEUR(subtotal, locale)}</td>
    </tr>
  );
}
