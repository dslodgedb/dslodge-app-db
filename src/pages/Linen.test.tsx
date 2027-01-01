// @vitest-environment jsdom
// Linen Control: folha da semana, um check por item (Towel, Sheet, Pillowcase, Blanket), totais e fechamento só pelo Admin.
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

type Row = { linen_bed_id: string; bed_id: string; bed_label: string; room_kind: string; room_code: string; room_sort: number; bed_number: number; resident_id: string | null; first_name: string | null; last_name: string | null; marks: Record<string, { by: string; at: string }> };
let sheetRows: Row[] = [];
let summary: Record<string, unknown> = {};
let weeks: { id: string; week_start: string; status: string; closed_by_name: string | null; closed_at: string | null }[] = [];
const rpc = vi.fn(async (name: string, _args?: unknown) => {
  if (name === "open_linen_week") return { data: "w1", error: null };
  if (name === "linen_weeks_list") return { data: weeks, error: null };
  if (name === "linen_sheet") return { data: sheetRows, error: null };
  if (name === "linen_summary") return { data: summary, error: null };
  return { data: null, error: null };
});
vi.mock("@/lib/supabase", () => ({ supabaseConfigured: true, supabase: { rpc: (n: string, a: unknown) => rpc(n, a) } }));
let management = false;
let canWrite = true;
vi.mock("@/auth/AuthProvider", () => ({
  useAuth: () => ({
    isManagement: management, staff: { id: "me", role: management ? "manager" : "porter" }, post: null, serverOffsetMs: 0,
    lodges: [{ id: "a", code: "AMIENS", name: "Amiens St.", short_name: "Amiens", has_dinner: true, has_laundry: false }],
    canWriteLodge: () => canWrite,
  }),
}));
vi.mock("@/lib/activeLodge", () => ({ useLodgeState: () => ["a", vi.fn()] }));

import { I18nProvider } from "@/i18n";
import { ToastProvider } from "@/components/Toast";
import { Linen } from "./Linen";

const counts = (o: Partial<Record<string, number>> = {}) => ({ towel: 0, sheet: 0, pillowcase: 0, blanket: 0, ...o });
const show = () => render(<I18nProvider><ToastProvider><MemoryRouter><Linen /></MemoryRouter></ToastProvider></I18nProvider>);
beforeAll(() => {
  HTMLDialogElement.prototype.showModal = function () { this.setAttribute("open", ""); };
  HTMLDialogElement.prototype.close = function () { this.removeAttribute("open"); };
});
beforeEach(() => {
  management = false; canWrite = true;
  weeks = [{ id: "w1", week_start: "2026-12-04", status: "open", closed_by_name: null, closed_at: null }];
  sheetRows = [
    { linen_bed_id: "lb1", bed_id: "b1", bed_label: "4A", room_kind: "room", room_code: "4", room_sort: 4, bed_number: 1, resident_id: "r1", first_name: "Joao", last_name: "Silva", marks: { towel: { by: "Office Amiens", at: "2026-12-04T10:30:00Z" } } },
    { linen_bed_id: "lb2", bed_id: "b2", bed_label: "4B", room_kind: "room", room_code: "4", room_sort: 4, bed_number: 2, resident_id: null, first_name: null, last_name: null, marks: {} },
  ];
  summary = { status: "open", opening: counts({ towel: 6 }), distributed: counts({ towel: 1 }), received: counts({ towel: 10 }), sent: counts({ towel: 2 }), variance: counts({ towel: 1 }), stock: counts({ towel: 14 }) };
});
afterEach(() => { cleanup(); vi.clearAllMocks(); });

describe("Linen: folha", () => {
  it("abre a semana da casa e mostra cama, residente e os 4 itens na ordem Towel, Sheet, Pillowcase, Blanket", async () => {
    show();
    await screen.findByText("4A");
    expect(rpc).toHaveBeenCalledWith("open_linen_week", { p_lodge: "a" });
    const headers = screen.getAllByRole("columnheader").map((h) => h.textContent);
    expect(headers.slice(2, 6)).toEqual(["Towel", "Sheet", "Pillowcase", "Blanket"]);
    expect(screen.getByText("Joao Silva")).toBeTruthy();
    const row = screen.getByText("4A").closest("tr")!;
    const boxes = within(row).getAllByRole("checkbox") as HTMLInputElement[];
    expect(boxes.map((b) => b.checked)).toEqual([true, false, false, false]);
  });
  it("the resident stays visible when scrolling sideways, and focus lights the row and the column", async () => {
    show();
    const row = (await screen.findByText("4A")).closest("tr")!;
    expect(row.querySelectorAll(".linen-fixed")).toHaveLength(2);
    expect(row.querySelector(".linen-fixed:nth-child(2)")!.textContent).toBe("Joao Silva");
    const css = readFileSync("src/interface-v3.css", "utf8");
    expect(css).toMatch(/\.linen-table \.linen-fixed \{[^}]*position:sticky/);
    expect(css).toMatch(/\.linen-table \.linen-fixed:nth-child\(2\) \{[^}]*left:56px/);
    const [, sheet] = within(row).getAllByRole("checkbox");
    fireEvent.focus(sheet);
    const lit = [...document.querySelectorAll(".is-lit")].map((c) => c.textContent || c.querySelector("input")?.getAttribute("aria-label"));
    expect(lit).toEqual(["Sheet", "4A Sheet", "4B Sheet"]);
    fireEvent.blur(sheet);
    expect(document.querySelectorAll(".is-lit")).toHaveLength(0);
  });
  it("o item marcado mostra quem e quando no tooltip", async () => {
    show();
    const row = (await screen.findByText("4A")).closest("tr")!;
    const [towel] = within(row).getAllByRole("checkbox");
    expect(towel.getAttribute("title")).toMatch(/Marked by Office Amiens/);
  });
  it("marcar e desmarcar chamam mark_linen", async () => {
    show();
    const row = (await screen.findByText("4A")).closest("tr")!;
    const boxes = within(row).getAllByRole("checkbox");
    fireEvent.click(boxes[1]);
    await waitFor(() => expect(rpc).toHaveBeenCalledWith("mark_linen", { p_linen_bed: "lb1", p_item: "sheet", p_done: true }));
    fireEvent.click(boxes[0]);
    await waitFor(() => expect(rpc).toHaveBeenCalledWith("mark_linen", { p_linen_bed: "lb1", p_item: "towel", p_done: false }));
  });
  it("a busca filtra por cama ou por nome do residente", async () => {
    show();
    await screen.findByText("4A");
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "joao" } });
    expect(screen.queryByText("4B")).toBeNull();
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "4b" } });
    expect(screen.queryByText("4A")).toBeNull();
    expect(screen.getByText("4B")).toBeTruthy();
  });
  it("sem permissão de escrita só lê: caixas desabilitadas e sem abrir a semana", async () => {
    canWrite = false;
    show();
    const row = (await screen.findByText("4A")).closest("tr")!;
    expect((within(row).getAllByRole("checkbox")[0] as HTMLInputElement).disabled).toBe(true);
    expect(rpc).not.toHaveBeenCalledWith("open_linen_week", expect.anything());
  });
  it("semana fechada: caixas desabilitadas e selo Closed", async () => {
    summary = { ...summary, status: "closed" };
    weeks = [{ id: "w1", week_start: "2026-12-04", status: "closed", closed_by_name: "Gestão", closed_at: "2026-12-05T09:00:00Z" }];
    show();
    const row = (await screen.findByText("4A")).closest("tr")!;
    expect((within(row).getAllByRole("checkbox")[0] as HTMLInputElement).disabled).toBe(true);
    expect(screen.getAllByText("Closed").length).toBeGreaterThan(0);
  });
});

describe("Linen: totais e fechamento", () => {
  it("mostra só In the Rooms, Received from Supplier e Sent to Wash (sem Opening, Variance, Stock)", async () => {
    show();
    await screen.findByText("4A");
    const totals = screen.getByRole("heading", { name: "Weekly totals" }).closest("section") as HTMLElement;
    const heads = within(totals).getAllByRole("columnheader").map((c) => c.textContent);
    expect(heads).toEqual(["Item", "In the Rooms", "Received from Supplier", "Sent to Wash"]);
    const row = within(totals).getByRole("row", { name: /Towel/ });
    const cells = within(row).getAllByRole("cell").map((c) => c.textContent);
    expect(cells[0]).toBe("Towel");
    expect(cells[1]).toBe("1");
    expect(within(row).getAllByRole("cell").slice(1).map((c) => c.getAttribute("data-label"))).toEqual(["In the Rooms", "Received from Supplier", "Sent to Wash"]); // no celular a tabela vira lista
  });
  it("salva Received from Supplier e Sent to Wash com save_linen_totals", async () => {
    show();
    await screen.findByText("4A");
    fireEvent.change(screen.getByLabelText("Received from Supplier Towel"), { target: { value: "12" } });
    fireEvent.change(screen.getByLabelText("Sent to Wash Towel"), { target: { value: "3" } });
    fireEvent.click(screen.getByRole("button", { name: "Save totals" }));
    await waitFor(() => expect(rpc).toHaveBeenCalledWith("save_linen_totals", { p_week: "w1", p_received: counts({ towel: 12 }), p_sent: counts({ towel: 3 }) }));
    expect(rpc).not.toHaveBeenCalledWith("set_linen_opening", expect.anything());
  });
  it("só o Admin vê Close week e fecha", async () => {
    show();
    await screen.findByText("4A");
    expect(screen.queryByRole("button", { name: "Close week" })).toBeNull();
    cleanup();
    management = true;
    show();
    fireEvent.click(await screen.findByRole("button", { name: "Close week" }));
    const dlg = document.querySelector("dialog[open]") as HTMLElement | null;
    if (dlg) fireEvent.click(within(dlg).getByRole("button", { name: "Close week" }));
    await waitFor(() => expect(rpc).toHaveBeenCalledWith("close_linen_week", { p_week: "w1" }));
  });
  it("o botão Print abre a folha impressa da semana", async () => {
    show();
    await screen.findByText("4A");
    expect(screen.getByRole("link", { name: "Print" }).getAttribute("href")).toBe("/linen/print?lodge=a&week=w1");
  });
});
