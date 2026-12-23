// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";

const rpc = vi.fn(); const toast = { success: vi.fn(), error: vi.fn(), info: vi.fn() };
let imports: Record<string, unknown>[] = [];
const tables = (t: string) => (t === "shop_items" ? [{ id: "i1", name: "Milk", category: "Dairy", tesco_url: "https://www.tesco.ie/shop/en-IE/products/252227824" }] : t === "receipt_imports" ? imports : []);
vi.mock("@/lib/supabase", () => ({ supabase: { from: (t: string) => { const q: Record<string, unknown> = {}; for (const m of ["select", "eq", "in", "order", "limit"]) q[m] = () => q; q.then = (ok: (v: unknown) => unknown) => Promise.resolve({ data: tables(t) }).then(ok); return q; }, rpc: (...a: unknown[]) => rpc(...a) } }));
vi.mock("@/components/Toast", () => ({ useToast: () => toast }));
import { PriceHistory } from "./PriceHistory";
import { I18nProvider } from "@/i18n";

const draft = { schema: 1, source_type: "tesco_page", supplier_code: "TSC", currency: "EUR", external_ref: "123456789", purchased_on: "2026-12-15", delivery_fee_cents: 0, service_fee_cents: null, document_total_cents: 750, estimated: false, warnings: [], lines: [{ product_id: "252227824", description: "Tesco Milk 2L", pack_label: "2L", quantity: 3, gross_cents: 750, seen_cents: [750], warnings: [] }] };
const post = (data: unknown, over: object = {}) => window.dispatchEvent(new MessageEvent("message", { data, origin: location.origin, source: window, ...over }));
const page = () => render(<I18nProvider><PriceHistory /></I18nProvider>);
let status = "draft_ready";

beforeEach(() => {
  HTMLDialogElement.prototype.showModal = function () { this.open = true; }; HTMLDialogElement.prototype.close = function () { this.open = false; };
  imports = []; status = "draft_ready"; vi.clearAllMocks();
  rpc.mockImplementation(async (fn: string, a: { p_draft?: unknown }) => {
    if (fn === "save_receipt_import") { imports = [{ id: "imp1", status, draft: a.p_draft, created_at: "2026-12-16T10:00:00Z" }]; return { data: "imp1", error: null }; }
    if (fn === "record_shop_purchase") return { data: { id: "p1", duplicate: false }, error: null };
    return { data: null, error: null };
  });
});
afterEach(cleanup);

describe("PriceHistory: rascunho da extensão", () => {
  it("pede, salva, avisa que recebeu e abre preenchido; só grava a compra quando a pessoa confirma", async () => {
    const sent = vi.spyOn(window, "postMessage");
    page();
    await waitFor(() => expect(sent).toHaveBeenCalledWith({ type: "dslodge:receipt-request" }, location.origin));
    post({ type: "dslodge:receipt-draft", id: "d1", draft });
    expect(await screen.findByDisplayValue("123456789")).toBeTruthy();
    expect(sent).toHaveBeenCalledWith({ type: "dslodge:receipt-ack", id: "d1" }, location.origin);
    expect(rpc.mock.calls.map((c) => c[0])).toEqual(["save_receipt_import"]);
    fireEvent.click(screen.getByRole("button", { name: "Confirm purchase", hidden: true }));
    await waitFor(() => expect(toast.success).toHaveBeenCalled());
    expect(rpc).toHaveBeenLastCalledWith("record_shop_purchase", { p_payload: expect.objectContaining({ source_type: "tesco_page", external_ref: "123456789", lines: [expect.objectContaining({ item_id: "i1", quantity: 3, gross_cents: 750 })] }), p_import: "imp1" });
  });
  it("ignora outra origem, outra janela e formato inválido", async () => {
    page(); await screen.findByText(/No confirmed purchases/);
    post({ type: "dslodge:receipt-draft", id: "d1", draft }, { origin: "https://evil.example" });
    post({ type: "dslodge:receipt-draft", id: "d1", draft }, { source: null });
    post({ type: "dslodge:receipt-draft", id: "d1", draft: { ...draft, schema: 9 } });
    await new Promise((r) => setTimeout(r, 50));
    expect(rpc).not.toHaveBeenCalled();
  });
  it("não avisa recebimento se não conseguiu salvar (a extensão mantém o rascunho)", async () => {
    rpc.mockResolvedValue({ data: null, error: { message: "not_authorised" } });
    const sent = vi.spyOn(window, "postMessage"); sent.mockClear();
    page(); await screen.findByText(/No confirmed purchases/);
    post({ type: "dslodge:receipt-draft", id: "d1", draft });
    await waitFor(() => expect(toast.error).toHaveBeenCalled());
    expect(sent.mock.calls.some((c) => (c[0] as { type: string }).type === "dslodge:receipt-ack")).toBe(false);
  });
  it("pedido já confirmado não abre de novo", async () => {
    status = "confirmed"; page(); await screen.findByText(/No confirmed purchases/);
    post({ type: "dslodge:receipt-draft", id: "d1", draft });
    await waitFor(() => expect(toast.info).toHaveBeenCalled());
    expect(screen.queryByDisplayValue("123456789")).toBeNull();
  });
  it("rascunho pendente pode ser retomado ou descartado", async () => {
    imports = [{ id: "imp9", status: "draft_ready", draft, created_at: "2026-12-16T10:00:00Z" }];
    page();
    fireEvent.click(await screen.findByRole("button", { name: "Discard" }));
    await waitFor(() => expect(rpc).toHaveBeenCalledWith("discard_receipt_import", { p_id: "imp9" }));
    fireEvent.click(await screen.findByRole("button", { name: "Review" }));
    expect(await screen.findAllByDisplayValue("7.50")).toHaveLength(2); // linha e total
  });
  it("referência já registrada avisa que nada mudou, em vez de dizer que gravou", async () => {
    imports = [{ id: "imp9", status: "draft_ready", draft, created_at: "2026-12-16T10:00:00Z" }];
    rpc.mockResolvedValue({ data: { id: "p1", duplicate: true }, error: null });
    page();
    fireEvent.click(await screen.findByRole("button", { name: "Review" }));
    fireEvent.click(await screen.findByRole("button", { name: "Confirm purchase", hidden: true }));
    await waitFor(() => expect(toast.info).toHaveBeenCalled());
    expect(toast.success).not.toHaveBeenCalled();
  });
});
