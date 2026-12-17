import { describe, expect, it } from "vitest";
import { orderRows, orderTotals } from "./purchaseExport";

const items = [
  { id: "i1", sort_order: 1, category: "Dairy & Chilled", name: "Milk" },
  { id: "i2", sort_order: 2, category: "Dairy & Chilled", name: "Butter" },
  { id: "i3", sort_order: 3, category: "Cleaning", name: "Bleach" },
];
const lines = [
  { item_id: "i1", standard_qty: 18, final_qty: 20, unit_price: "1.20" },
  { item_id: "i2", standard_qty: 4, final_qty: 0, unit_price: null },
  { item_id: "i3", standard_qty: 2, final_qty: 2, unit_price: null },
];

describe("lista de compras para exportar", () => {
  it("só entra o que será comprado, na ordem da lista, com subtotal e preço em branco quando falta", () => {
    const rows = orderRows(items, lines);
    expect(rows.map((r) => r.name)).toEqual(["Milk", "Bleach"]);
    expect(rows[0]).toEqual({ category: "Dairy & Chilled", name: "Milk", standard: 18, qty: 20, price: 1.2, subtotal: 24 });
    expect(rows[1].price).toBeNull();
    expect(rows[1].subtotal).toBeNull();
  });
  it("total soma só o que tem preço e conta o que está sem preço", () => {
    expect(orderTotals(orderRows(items, lines))).toEqual({ products: 2, total: 24, missingPrice: 1 });
  });
  it("pedido vazio dá lista vazia", () => {
    expect(orderRows(items, [])).toEqual([]);
    expect(orderTotals([])).toEqual({ products: 0, total: 0, missingPrice: 0 });
  });
});
