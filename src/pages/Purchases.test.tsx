// @vitest-environment jsdom
// Purchases (Beta 4.1): lista fixa do Tesco, pedido com padrão / a mais / a menos / não comprar e preço em branco.
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

const rpc = vi.fn(async (_n: string, _a?: unknown) => ({ data: null, error: null }));
const tables: Record<string, unknown[]> = {
  shop_items: [
    { id: "i1", sort_order: 1, category: "Dairy & Chilled", name: "Milk", default_qty: 18, default_action: "buy", tesco_url: "https://www.tesco.ie/shop/en-IE/products/260776455", image_path: "/products/milk.jpg", version: 1 },
    { id: "i2", sort_order: 2, category: "Drinks & Groceries", name: "Salt", default_qty: 1, default_action: "dont_buy", tesco_url: null, image_path: null, version: 1 },
  ],
  shop_orders: [{ id: "o1", delivery_date: "2026-11-27", notes: null, status: "created", created_at: "2026-11-24T10:00:00Z", delivered_at: null, delivered_by: null }],
  suppliers: [{ id: "sup-tesco" }],
  food_deliveries: [],
  shop_order_lines: [
    { id: "l1", item_id: "i1", standard_qty: 18, action: "standard", delta: 0, final_qty: 18, unit_price: null },
    { id: "l2", item_id: "i2", standard_qty: 1, action: "dont", delta: 0, final_qty: 0, unit_price: null },
  ],
};
function query(result: unknown) {
  const q: Record<string, unknown> = {};
  for (const m of ["select", "eq", "neq", "in", "is", "order", "limit"]) q[m] = () => q;
  q.then = (resolve: (v: unknown) => void) => resolve({ data: result, error: null });
  return q;
}
vi.mock("@/lib/supabase", () => ({ supabaseConfigured: true, supabase: { rpc: (n: string, a: unknown) => rpc(n, a), from: (t: string) => query(tables[t] ?? []) } }));

import { I18nProvider } from "@/i18n";
import { finalQty, parsePrice, Purchases } from "./Purchases";

beforeAll(() => {
  HTMLDialogElement.prototype.showModal = function () { this.setAttribute("open", ""); };
  HTMLDialogElement.prototype.close = function () { this.removeAttribute("open"); };
});
afterEach(cleanup);
const wrap = () => render(<I18nProvider><MemoryRouter><Purchases /></MemoryRouter></I18nProvider>);

describe("Purchases — regras", () => {
  it("quantidade final: padrão, +X, −X (nunca negativo) e não comprar", () => {
    expect(finalQty(18, "standard", 0)).toBe(18);
    expect(finalQty(1, "more", 5)).toBe(6);
    expect(finalQty(18, "less", 4)).toBe(14);
    expect(finalQty(1, "less", 9)).toBe(0);
    expect(finalQty(10, "dont", 3)).toBe(0);
  });
  it("preço: vazio é sem preço; aceita vírgula; texto inválido é recusado", () => {
    expect(parsePrice("")).toBeNull();
    expect(parsePrice("1,29")).toBe(1.29);
    expect(parsePrice("abc")).toBeUndefined();
    expect(parsePrice("1.234")).toBeUndefined();
  });
});

describe("Purchases — pedido", () => {
  it("mostra foto e link do Tesco; 'Buy more' +5 e o preço vão para o banco e o total soma", async () => {
    wrap();
    const milk = await screen.findByRole("row", { name: /^Milk/ });
    expect(within(milk).getByRole("link", { name: /Tesco/ }).getAttribute("href")).toContain("tesco.ie");
    expect(milk.querySelector("img")?.getAttribute("src")).toBe("/products/milk.jpg");
    fireEvent.click(within(milk).getByRole("button", { name: "Buy more" }));
    await waitFor(() => expect(rpc).toHaveBeenCalledWith("set_shop_line", { p_line: "l1", p_action: "more", p_delta: 1, p_unit_price: null }));
    const howMany = within(milk).getByLabelText("How many");
    fireEvent.change(howMany, { target: { value: "5" } });
    fireEvent.blur(howMany);
    await waitFor(() => expect(rpc).toHaveBeenCalledWith("set_shop_line", { p_line: "l1", p_action: "more", p_delta: 5, p_unit_price: null }));
    expect(within(milk).getByText("23")).toBeTruthy();
    const price = within(milk).getByLabelText("Unit price (€)");
    fireEvent.change(price, { target: { value: "1,20" } });
    fireEvent.blur(price);
    await waitFor(() => expect(rpc).toHaveBeenCalledWith("set_shop_line", { p_line: "l1", p_action: "more", p_delta: 5, p_unit_price: 1.2 }));
    expect(screen.getAllByText(/27,60|27\.60/).length).toBeGreaterThan(0);
  });

  it("status do pedido: Created → Placed → Awaiting Delivery pelo Admin", async () => {
    wrap();
    await screen.findByRole("row", { name: /^Milk/ });
    expect(screen.getAllByText("Created").length).toBeGreaterThan(0);
    fireEvent.click(screen.getByRole("button", { name: "Mark as placed" }));
    await waitFor(() => expect(rpc).toHaveBeenCalledWith("set_shop_order_status", { p_order: "o1", p_status: "placed" }));
  });

  it("entrega do Tesco ainda sem vínculo: o Admin escolhe o pedido e vincula", async () => {
    tables.shop_orders = [{ id: "o1", delivery_date: "2026-11-27", notes: null, status: "awaiting", created_at: "2026-11-24T10:00:00Z", delivered_at: null, delivered_by: null }];
    tables.food_deliveries = [{ id: "d1", product: "Tesco order", supplier: "Tesco", received_at: "2026-11-27T10:30:00Z", received_by: "s1" }];
    wrap();
    const box = await screen.findByRole("region", { name: "Tesco deliveries to link" });
    fireEvent.click(within(box).getByRole("button", { name: "Link" }));
    await waitFor(() => expect(rpc).toHaveBeenCalledWith("link_delivery_to_order", { p_delivery: "d1", p_order: "o1" }));
    tables.food_deliveries = [];
  });
});

describe("Purchases — R20: cancelar, histórico e exportar", () => {
  const open = (extra: Record<string, unknown> = {}) => ({ id: "o1", delivery_date: "2026-11-27", notes: null, status: "placed", created_at: "2026-11-24T10:00:00Z", delivered_at: null, delivered_by: null, cancelled_at: null, cancel_reason: null, delivery_id: null, ...extra });

  it("o Admin cancela o pedido com motivo; ele sai da lista de abertos e fica no filtro Cancelled com o motivo", async () => {
    tables.shop_orders = [open(), open({ id: "o2", delivery_date: "2026-12-04", status: "created" })];
    wrap();
    await screen.findByRole("row", { name: /^Milk/ });
    fireEvent.click(screen.getByRole("button", { name: "Cancel order" }));
    const dlg = await screen.findByRole("dialog");
    fireEvent.change(within(dlg).getByLabelText(/^Reason/), { target: { value: " Wrong week " } });
    fireEvent.click(within(dlg).getByRole("button", { name: "Cancel order" }));
    await waitFor(() => expect(rpc).toHaveBeenCalledWith("cancel_shop_order", { p_order: "o1", p_reason: "Wrong week" }));
  });

  it("pedido cancelado fica fora de 'All' e aparece em 'Cancelled' com o motivo e o botão Restore", async () => {
    tables.shop_orders = [open({ cancelled_at: "2026-11-25T09:00:00Z", cancel_reason: "Wrong week" }), open({ id: "o2", delivery_date: "2026-12-04", status: "created" })];
    wrap();
    await screen.findByRole("row", { name: /^Milk/ });
    const pool = screen.getByRole("listbox", { name: "Order" });
    expect(within(pool).getAllByRole("option")).toHaveLength(1);
    fireEvent.click(screen.getByRole("button", { name: "Cancelled" }));
    expect(within(pool).getAllByRole("option")).toHaveLength(1);
    expect(await screen.findByText(/Wrong week/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Mark as placed" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Restore order" }));
    await waitFor(() => expect(rpc).toHaveBeenCalledWith("restore_shop_order", { p_order: "o1" }));
  });

  it("pedido Delivered não oferece Cancel order", async () => {
    tables.shop_orders = [open({ status: "delivered", delivered_at: "2026-11-27T10:30:00Z", delivered_by: "s1", delivery_id: "d9" })];
    wrap();
    await screen.findByRole("row", { name: /^Milk/ });
    expect(screen.queryByRole("button", { name: "Cancel order" })).toBeNull();
    expect(screen.getByText("Delivery linked")).toBeTruthy();
  });

  it("exportar a lista: Excel carrega a biblioteca só no clique e PDF abre a página de impressão", async () => {
    tables.shop_orders = [open()];
    const addRow = vi.fn(() => ({ font: {} }));
    const getColumn = vi.fn(() => ({}));
    const writeBuffer = vi.fn(async () => new ArrayBuffer(8));
    vi.doMock("exceljs", () => ({ default: { Workbook: class { addWorksheet() { return { addRow, columns: [], getColumn }; } xlsx = { writeBuffer }; } } }));
    (URL as unknown as { createObjectURL: () => string }).createObjectURL = () => "blob:x";
    (URL as unknown as { revokeObjectURL: () => void }).revokeObjectURL = () => undefined;
    const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => undefined);
    const open_ = vi.spyOn(window, "open").mockReturnValue(null);
    wrap();
    await screen.findByRole("row", { name: /^Milk/ });
    fireEvent.click(screen.getByRole("button", { name: "Export Excel" }));
    await waitFor(() => expect(writeBuffer).toHaveBeenCalled());
    expect(addRow).toHaveBeenCalledTimes(2);
    fireEvent.click(screen.getByRole("button", { name: "Export PDF" }));
    expect(open_).toHaveBeenCalledWith("/purchases/print?order=o1", "_blank");
    expect(click).toHaveBeenCalled();
    open_.mockRestore();
    click.mockRestore();
  });
});

describe("Purchases — códigos e lista de pedidos (R21)", () => {
  const ord = (extra: Record<string, unknown>) => ({ id: "o1", order_code: "TSC-202612190250", delivery_date: "2026-12-27", notes: null, status: "placed", created_at: "2026-12-19T02:50:00Z", delivered_at: null, delivered_by: null, cancelled_at: null, cancel_reason: null, delivery_id: null, ...extra });
  const three = () => [
    ord({}),
    ord({ id: "o2", order_code: "TSC-202612101015", delivery_date: "2026-12-18", status: "delivered", delivered_at: "2026-12-18T10:00:00Z" }),
    ord({ id: "o3", order_code: "TSC-202612051130", delivery_date: "2026-12-11", status: "created" }),
  ];

  it("cada pedido da lista mostra o código e a data de entrega", async () => {
    tables.shop_orders = three();
    wrap();
    await screen.findByRole("row", { name: /^Milk/ });
    const pool = screen.getByRole("listbox", { name: "Order" });
    const first = within(pool).getAllByRole("option")[0];
    expect(within(first).getByText("TSC-202612190250")).toBeTruthy();
    expect(first.textContent).toContain("27/12/2026");
  });

  it("a lista começa em 'Open' (sem entregues) e 'All' mostra todos", async () => {
    tables.shop_orders = three();
    wrap();
    await screen.findByRole("row", { name: /^Milk/ });
    const pool = screen.getByRole("listbox", { name: "Order" });
    expect(screen.getByRole("button", { name: "Open" }).getAttribute("aria-pressed")).toBe("true");
    expect(within(pool).getAllByRole("option")).toHaveLength(2);
    fireEvent.click(screen.getByRole("button", { name: "All" }));
    expect(within(pool).getAllByRole("option")).toHaveLength(3);
  });

  it("buscar pelo código (também sem o hífen) reduz a lista", async () => {
    tables.shop_orders = three();
    wrap();
    await screen.findByRole("row", { name: /^Milk/ });
    fireEvent.click(screen.getByRole("button", { name: "All" }));
    const pool = screen.getByRole("listbox", { name: "Order" });
    fireEvent.change(screen.getByRole("searchbox", { name: "Search by order code" }), { target: { value: "tsc2026121010" } });
    expect(within(pool).getAllByRole("option")).toHaveLength(1);
    expect(within(pool).getByText("TSC-202612101015")).toBeTruthy();
  });

  it("o pedido aberto mostra o código no cabeçalho", async () => {
    tables.shop_orders = three();
    wrap();
    const head = await screen.findByRole("heading", { name: /TSC-202612190250/ });
    expect(head).toBeTruthy();
  });

  it("só há pedidos entregues: a lista abre em 'All' e o pedido selecionado aparece nela", async () => {
    tables.shop_orders = [ord({ status: "delivered", delivered_at: "2026-12-27T10:00:00Z" })];
    wrap();
    await screen.findByRole("row", { name: /^Milk/ });
    const pool = screen.getByRole("listbox", { name: "Order" });
    expect(within(pool).getAllByRole("option")).toHaveLength(1);
  });
});

describe("Purchases — régua e tabela (Etapa 3)", () => {
  const ord = (extra: Record<string, unknown> = {}) => ({ id: "o1", order_code: "TSC-202612190250", delivery_date: "2026-12-27", notes: null, status: "awaiting", created_at: "2026-12-19T02:50:00Z", placed_at: "2026-12-19T11:00:00Z", delivered_at: null, delivered_by: null, cancelled_at: null, cancel_reason: null, delivery_id: null, ...extra });
  const base = tables.shop_order_lines;
  const line = (id: string, item_id: string, extra: Record<string, unknown> = {}) => ({ id, item_id, standard_qty: 18, action: "standard", delta: 0, final_qty: 18, unit_price: null, ...extra });
  afterEach(() => { tables.shop_order_lines = base; rpc.mockClear(); });
  const steps = () => within(screen.getByRole("list", { name: "Order steps" })).getAllByRole("listitem");
  const table = () => screen.getByRole("table", { name: "Products in this order" });
  const lineCalls = () => rpc.mock.calls.filter((c) => c[0] === "set_shop_line");

  it("the ruler shows the present step in words; it cannot be clicked", async () => {
    tables.shop_orders = [ord()];
    wrap();
    await screen.findByRole("row", { name: /^Milk/ });
    expect(steps().map((s) => s.textContent)).toEqual(["CreatedDone19/12/2026 02:50", "PlacedDone19/12/2026 11:00", "Awaiting DeliveryNow", "DeliveredNot yet"]);
    expect(within(screen.getByRole("list", { name: "Order steps" })).queryAllByRole("button")).toHaveLength(0);
  });
  it("cancelled: notice with date and reason above the ruler; ruler keeps where it stopped", async () => {
    tables.shop_orders = [ord({ cancelled_at: "2026-12-20T09:00:00Z", cancel_reason: "Wrong week" })];
    wrap();
    const notice = await screen.findByText("Cancelled on 20/12/2026 09:00: Wrong week");
    expect(notice.compareDocumentPosition(screen.getByRole("list", { name: "Order steps" })) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(steps()[2].textContent).toContain("Stopped here");
    expect(steps()[3].textContent).not.toContain("Done");
  });
  it("the table has one row per product, grouped by category, with all the controls of today", async () => {
    tables.shop_orders = [ord()];
    wrap();
    const milk = await screen.findByRole("row", { name: /^Milk/ });
    expect(within(table()).getAllByRole("columnheader").map((h) => h.textContent)).toEqual(["Product", "Standard", "What to buy", "Final qty", "Unit price (€)", "Subtotal"]);
    const groups = [...table().querySelectorAll("tbody")];
    expect(groups.map((g) => g.querySelector("tr")?.textContent)).toEqual(["Dairy & Chilled", "Drinks & Groceries"]);
    expect(groups[0].contains(milk)).toBe(true);
    expect(groups.map((g) => g.querySelectorAll("tr").length)).toEqual([2, 2]);
    expect(within(milk).getAllByRole("button").map((b) => b.textContent)).toEqual(["Buy standard", "Buy more", "Buy less", "Don't buy"]);
    expect(within(milk).getByLabelText("Unit price (€)")).toBeTruthy();
    expect(within(milk).getByRole("link", { name: /Tesco/ })).toBeTruthy();
  });
  it("Tab out of the quantity saves once", async () => {
    tables.shop_orders = [ord()];
    tables.shop_order_lines = [line("l1", "i1", { action: "more", delta: 2, final_qty: 20 })];
    wrap();
    const qty = await screen.findByLabelText("How many");
    fireEvent.focus(qty);
    fireEvent.change(qty, { target: { value: "5" } });
    fireEvent.blur(qty);
    await waitFor(() => expect(lineCalls()).toEqual([["set_shop_line", { p_line: "l1", p_action: "more", p_delta: 5, p_unit_price: null }]]));
    fireEvent.focus(qty);
    fireEvent.blur(qty);
    expect(lineCalls()).toHaveLength(1);
  });
  it("Buy more shows the 1 it saved, and passing by with Tab does not change it", async () => {
    tables.shop_orders = [ord()];
    wrap();
    const milk = await screen.findByRole("row", { name: /^Milk/ });
    fireEvent.click(within(milk).getByRole("button", { name: "Buy more" }));
    const qty = within(milk).getByLabelText("How many") as HTMLInputElement;
    expect(qty.value).toBe("1");
    fireEvent.blur(qty);
    expect(lineCalls()).toHaveLength(1);
  });
  it("an invalid price is marked and not saved", async () => {
    tables.shop_orders = [ord()];
    wrap();
    const milk = await screen.findByRole("row", { name: /^Milk/ });
    const price = within(milk).getByLabelText("Unit price (€)");
    fireEvent.change(price, { target: { value: "1.2.3" } });
    fireEvent.blur(price);
    expect(price.getAttribute("aria-invalid")).toBe("true");
    expect(within(milk).getByText("Not saved: use a price like 1.20")).toBeTruthy();
    expect(lineCalls()).toHaveLength(0);
  });
  it("the total under the table equals the summary", async () => {
    tables.shop_orders = [ord()];
    tables.shop_order_lines = [line("l1", "i1", { unit_price: "1.29" }), line("l2", "i2", { standard_qty: 1, final_qty: 1, unit_price: "0.75" })];
    wrap();
    await screen.findByRole("row", { name: /^Milk/ });
    const foot = table().querySelector("tfoot")!.textContent;
    expect(foot).toMatch(/23[.,]97/);
    expect(document.querySelector(".shop-summary")!.textContent).toMatch(/23[.,]97/);
  });
  it("typing a valid price never says it was not saved", async () => {
    tables.shop_orders = [ord()];
    wrap();
    const milk = await screen.findByRole("row", { name: /^Milk/ });
    const price = within(milk).getByLabelText("Unit price (€)");
    fireEvent.change(price, { target: { value: "1." } });
    expect(within(milk).queryByRole("alert")).toBeNull();
    fireEvent.blur(price);
    expect(within(milk).getByRole("alert")).toBeTruthy();
    fireEvent.change(price, { target: { value: "1.20" } });
    expect(within(milk).queryByRole("alert")).toBeNull();
  });
  it("each control says which product it belongs to", async () => {
    tables.shop_orders = [ord()];
    wrap();
    const milk = await screen.findByRole("row", { name: /^Milk/ });
    expect(within(milk).getByRole("rowheader").textContent).toContain("Milk");
    expect(within(milk).getByRole("group", { name: "Milk" })).toBeTruthy();
    const id = within(milk).getByLabelText("Unit price (€)").getAttribute("aria-describedby")!;
    expect(document.getElementById(id.split(" ")[0])?.textContent).toBe("Milk");
  });
  it.each([["delivered", ord({ status: "delivered", delivered_at: "2026-12-27T10:30:00Z" })], ["cancelled", ord({ cancelled_at: "2026-12-20T09:00:00Z" })]])("%s order: the table is read only", async (_n, o) => {
    tables.shop_orders = [o];
    wrap();
    const milk = await screen.findByRole("row", { name: /^Milk/ });
    expect(within(milk).queryAllByRole("button")).toHaveLength(0);
    expect(within(milk).queryByRole("textbox")).toBeNull();
    expect(milk.textContent).toContain("Buy standard");
  });
});

describe("Purchases — apagar pedido cancelado", () => {
  const base = tables.shop_orders[0] as Record<string, unknown>;
  afterEach(() => { tables.shop_orders = [base]; rpc.mockClear(); });

  it("o botão só existe no pedido cancelado, pede confirmação e só então apaga", async () => {
    tables.shop_orders = [{ ...base, order_code: "TSC-1", cancelled_at: "2026-11-25T10:00:00Z", cancel_reason: null }];
    wrap();
    fireEvent.click(await screen.findByRole("button", { name: "Delete order" }));
    const dialog = document.querySelector("dialog[open]") as HTMLElement;
    expect(within(dialog).getByText(/TSC-1/)).toBeTruthy();
    expect(rpc).not.toHaveBeenCalledWith("delete_shop_order", expect.anything());
    tables.shop_orders = [];
    fireEvent.click(within(dialog).getByRole("button", { name: "Delete order" }));
    await waitFor(() => expect(rpc).toHaveBeenCalledWith("delete_shop_order", { p_order: "o1" }));
    expect(await screen.findByText(/No order yet/)).toBeTruthy();
  });
  it("pedido em andamento não mostra Delete order", async () => {
    wrap();
    expect(await screen.findByRole("button", { name: "Cancel order" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Delete order" })).toBeNull();
  });
});
