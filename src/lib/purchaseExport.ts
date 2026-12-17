export type ExportItem = { id: string; sort_order: number; category: string; name: string };
export type ExportLine = { item_id: string; standard_qty: number; final_qty: number; unit_price: string | null };
export type ExportRow = { category: string; name: string; standard: number; qty: number; price: number | null; subtotal: number | null };

/** Lista de compras: só o que vai ser comprado (quantidade final > 0), na ordem da lista padrão. */
export function orderRows(items: ExportItem[], lines: ExportLine[]): ExportRow[] {
  const byItem = new Map(lines.map((l) => [l.item_id, l]));
  return [...items]
    .sort((a, b) => a.sort_order - b.sort_order)
    .flatMap((i) => {
      const l = byItem.get(i.id);
      if (!l || l.final_qty <= 0) return [];
      const price = l.unit_price === null || l.unit_price === "" ? null : Number(l.unit_price);
      return [{ category: i.category, name: i.name, standard: l.standard_qty, qty: l.final_qty, price, subtotal: price === null ? null : Math.round(price * l.final_qty * 100) / 100 }];
    });
}

export function orderTotals(rows: ExportRow[]): { products: number; total: number; missingPrice: number } {
  return {
    products: rows.length,
    total: Math.round(rows.reduce((s, r) => s + (r.subtotal ?? 0), 0) * 100) / 100,
    missingPrice: rows.filter((r) => r.price === null).length,
  };
}

/** Excel: a biblioteca só é baixada quando alguém clica em exportar. */
export async function downloadOrderXlsx(rows: ExportRow[], meta: { title: string; fileName: string; headers: [string, string, string, string, string, string] }): Promise<void> {
  const { default: ExcelJS } = await import("exceljs");
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet(meta.title.slice(0, 31));
  ws.addRow(meta.headers).font = { bold: true };
  for (const r of rows) ws.addRow([r.category, r.name, r.standard, r.qty, r.price, r.subtotal]);
  ws.columns = [{ width: 24 }, { width: 34 }, { width: 10 }, { width: 10 }, { width: 12 }, { width: 12 }];
  ws.getColumn(5).numFmt = "€#,##0.00";
  ws.getColumn(6).numFmt = "€#,##0.00";
  const buf = await wb.xlsx.writeBuffer();
  const url = URL.createObjectURL(new Blob([buf], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = meta.fileName;
  a.click();
  URL.revokeObjectURL(url);
}
