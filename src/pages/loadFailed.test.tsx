// @vitest-environment jsdom
// Uma falha de carga nunca pode parecer lista vazia, em nenhuma tela. O Supabase aqui falha ou devolve vazio.
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ReactElement } from "react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ fails: (_name: string): boolean => false, rows: {} as Record<string, unknown>, calls: [] as string[], lodges: [] as unknown[] }));
vi.mock("@/lib/supabase", () => {
  const RPC: Record<string, unknown> = {
    no_show_review: { operational_day: "2026-12-28", day_finished: true, complete: true, reviews: { day: null, night: null }, pending_slots: [], candidates: [], confirmed: [] },
    report_period: {}, report_purchases: null, param_value: null, open_linen_week: "w1", attention_items: {}, my_open_post: null, person_summary: null,
    linen_summary: null, report_by_code: null,
  };
  const answer = (name: string, single = false) => {
    h.calls.push(name);
    if (h.fails(name)) return { data: null, error: { message: "Failed to fetch" } };
    if (name in h.rows) return { data: h.rows[name], error: null };
    return { data: single ? null : name in RPC ? RPC[name] : [], error: null };
  };
  const query = (name: string) => {
    let single = false;
    const q: unknown = new Proxy({}, {
      get: (_x, k) => k === "then"
        ? (ok: (v: unknown) => void, no: (e: unknown) => void) => Promise.resolve().then(() => answer(name, single)).then(ok, no)
        : () => { if (k === "single" || k === "maybeSingle") single = true; return q; },
    });
    return q;
  };
  const channel = { on: () => channel, subscribe: () => channel, unsubscribe: () => undefined };
  return { supabaseConfigured: true, supabase: { rpc: query, from: query, channel: () => channel, removeChannel: () => undefined } };
});
vi.mock("@/auth/AuthProvider", () => {
  const lodge = { id: "a", code: "AMIENS", name: "Amiens St.", short_name: "Amiens", has_dinner: true, has_laundry: true };
  h.lodges = [lodge];
  const auth = { isManagement: true, isStation: false, post: null, staff: { id: "me", role: "manager", full_name: "Me", display_name: null }, get lodges() { return h.lodges as (typeof lodge)[]; }, serverOffsetMs: 0, canWriteLodge: () => true, refresh: async () => undefined };
  return { useAuth: () => auth };
});

import { ToastProvider } from "@/components/Toast";
import { I18nProvider } from "@/i18n";
import { ActiveLodgeProvider } from "@/lib/activeLodge";
import { ScopeSelect } from "@/components/ScopeSelect";
import { Absences } from "./Absences";
import { Audit } from "./Audit";
import { BedMap } from "./BedMap";
import { Deliveries } from "./Deliveries";
import { Dinner } from "./Dinner";
import { Fridge } from "./Fridge";
import { Handover } from "./Handover";
import { Hours } from "./Hours";
import { Laundry } from "./Laundry";
import { Linen } from "./Linen";
import { LinenPrint } from "./LinenPrint";
import { NoShows } from "./NoShows";
import { Notifications } from "./Notifications";
import { PriceHistory } from "./PriceHistory";
import { PrintSheet } from "./PrintSheet";
import { Purchases } from "./Purchases";
import { PurchasesPrint } from "./PurchasesPrint";
import { Reports } from "./Reports";
import { Rota } from "./Rota";
import { Seen } from "./Seen";
import { Settings } from "./Settings";
import { Structure } from "./Structure";
import { Tasks } from "./Tasks";
import { Users } from "./Users";
import { Vacations } from "./Vacations";
import { Warnings } from "./Warnings";

const TEXT = "This page could not be loaded. Nothing was lost.";
const print = vi.fn();
beforeAll(() => {
  HTMLDialogElement.prototype.showModal = function () { this.setAttribute("open", ""); };
  HTMLDialogElement.prototype.close = function () { this.removeAttribute("open"); };
  window.print = print;
});
beforeEach(() => { h.fails = () => false; h.rows = {}; h.calls = []; print.mockClear(); sessionStorage.clear(); localStorage.clear(); });
afterEach(cleanup);
const open = (page: ReactElement, url = "/") => render(<MemoryRouter initialEntries={[url]}><I18nProvider><ToastProvider>{page}</ToastProvider></I18nProvider></MemoryRouter>);
const retry = () => { for (const b of screen.getAllByRole("button", { name: "Try again" })) fireEvent.click(b); };
const recovered = () => waitFor(() => expect(screen.queryByRole("button", { name: "Try again" })).toBeNull());

type Case = [name: string, page: ReactElement, empty: string | RegExp | null, url?: string];
const PAGES: Case[] = [
  ["Absences", <Absences />, "No absences."],
  ["Audit", <Audit />, "No events"],
  ["Bed map", <BedMap />, /^0 occupied/],
  ["Food Delivery", <Deliveries />, "No deliveries recorded."],
  ["Dinner", <Dinner />, "0"],
  ["Fridge", <Fridge />, /No reading yet\./],
  ["Handover", <Handover />, "Nothing recorded for this day."],
  ["Hours", <Hours />, null],
  ["Laundry", <Laundry />, null],
  ["Linen", <Linen />, null],
  ["No Shows", <NoShows />, "Nobody without evidence of presence."],
  ["Notifications", <Notifications />, "No notifications."],
  ["Price history", <PriceHistory />, "No confirmed purchases yet. Record the first one to start the history."],
  ["Purchases", <Purchases />, "No order yet. Create the first one from the standard list."],
  ["Reports", <Reports />, null],
  ["Roster", <Rota />, null],
  ["Seen", <Seen />, "Everybody has been seen in this shift."],
  ["Settings, notifications", <Settings />, null, "/settings?tab=notifications"],
  ["Settings, Handover tags", <Settings />, null, "/settings?tab=handover"],
  ["Registers, rooms", <Structure />, null, "/structure?tab=rooms"],
  ["Registers, fridges", <Structure />, null, "/structure?tab=fridges"],
  ["Registers, laundry", <Structure />, null, "/structure?tab=laundry"],
  ["Registers, suppliers", <Structure />, null, "/structure?tab=suppliers"],
  ["Registers, houses", <Structure />, null, "/structure?tab=houses"],
  ["Daily Tasks", <Tasks />, "No tasks for this shift."],
  ["People", <Users />, null],
  ["Holidays", <Vacations />, null],
  ["Warnings", <Warnings />, "No Warnings."],
];

describe("a failed load is not an empty list", () => {
  it.each(PAGES)("%s", async (_name, page, empty, url) => {
    h.fails = () => true;
    open(page, url);
    expect((await screen.findAllByText(TEXT)).length).toBeGreaterThan(0);
    if (empty) expect(screen.queryAllByText(empty)).toHaveLength(0);
    expect(document.querySelector(".skeleton")).toBeNull();
    h.fails = () => false;
    retry();
    await recovered();
    if (empty) expect((await screen.findAllByText(empty)).length).toBeGreaterThan(0);
  });
});

const PRINTS: Case[] = [
  ["Check-In sheet", <PrintSheet />, null, "/print/sheet?lodge=a&day=2026-12-28"],
  ["Linen sheet", <LinenPrint />, null, "/linen/print?lodge=a&week=w1"],
  ["Shopping list", <PurchasesPrint />, null, "/purchases/print?order=o1"],
];
describe("a sheet that failed to load is never printed", () => {
  it.each(PRINTS)("%s", async (_name, page, _e, url) => {
    h.fails = () => true;
    open(page, url);
    expect(await screen.findByText(TEXT)).toBeTruthy();
    expect(document.querySelector(".print-table")).toBeNull();
    await new Promise((r) => setTimeout(r, 500));
    expect(print).not.toHaveBeenCalled();
    h.fails = () => false;
    retry();
    await recovered();
    expect(document.querySelector(".print-table")).not.toBeNull();
  });
});

describe("part of the page failed", () => {
  const note = { id: "e1", lodge_id: "a", kind: "note", body: "Tap dripping", occurred_at: new Date().toISOString(), created_at: new Date().toISOString(), created_by: "me", status: "active", round_slot: null, operational_day: "2026-12-28" };
  it("Handover keeps the entries and says something is missing when their report codes fail", async () => {
    h.rows = { handover_entries: [note] };
    h.fails = (n) => n === "attention_items";
    open(<Handover />);
    expect(await screen.findByText("Tap dripping")).toBeTruthy();
    expect(screen.getByText(TEXT)).toBeTruthy();
  });
  it("Handover says so when the Welfare Check times fail, and asks for them again", async () => {
    h.fails = (n) => n === "round_slots";
    open(<Handover />);
    expect(await screen.findByText(TEXT)).toBeTruthy();
    h.fails = () => false; h.rows = { round_slots: ["07:00", "19:00"] };
    retry();
    expect(await screen.findByRole("button", { name: /07:00|19:00/ })).toBeTruthy(); // só aparece o horário do turno atual
    await recovered();
  });
  it("Roster keeps the week but warns when the uncovered shifts could not be checked", async () => {
    h.fails = (n) => n === "coverage_gaps";
    open(<Rota />);
    expect(await screen.findByText(TEXT)).toBeTruthy();
    expect(document.querySelector(".rota-week")).not.toBeNull();
  });
  it("Dinner takes no marks when it does not know if the service was closed", async () => {
    h.fails = (n) => n === "dinner_summary";
    h.rows = { dinner_sheet: [{ stay_id: "s1", resident_id: "r1", first_name: "Ahmed", last_name: "Walsh", bed_label: "1A", served: null }] };
    open(<Dinner />);
    expect(await screen.findByText(TEXT)).toBeTruthy();
    expect(screen.queryByText("Ahmed Walsh")).toBeNull();
  });
  it("Purchases shows no total when the order lines fail", async () => {
    h.rows = { shop_orders: [{ id: "o1", order_code: "TSC-1", delivery_date: "2026-12-30", notes: null, status: "created", created_at: "2026-12-28T10:00:00Z", placed_at: null, delivered_at: null, delivered_by: null, cancelled_at: null, cancel_reason: null, delivery_id: null }] };
    h.fails = (n) => n === "shop_order_lines";
    open(<Purchases />);
    expect(await screen.findByText(TEXT)).toBeTruthy();
    expect(document.querySelector(".shop-summary")).toBeNull();
  });
  it("No Shows never leaves another day's list on screen with the Confirm button", async () => {
    h.rows = { no_show_review: { operational_day: "2026-12-27", day_finished: true, complete: true, reviews: { day: null, night: null }, pending_slots: [], confirmed: [], candidates: [{ stay_id: "s1", resident_id: "r1", first_name: "Ahmed", last_name: "Walsh", room_kind: "room", room_code: "1", bed_label: "1A", month_count: 0 }] } };
    open(<NoShows />);
    expect(await screen.findByText("Ahmed Walsh")).toBeTruthy();
    h.fails = (n) => n === "no_show_review";
    fireEvent.change(document.querySelector('input[type="date"]')!, { target: { value: "2026-12-20" } });
    expect(await screen.findByText(TEXT)).toBeTruthy();
    expect(screen.queryByText("Ahmed Walsh")).toBeNull();
  });
  it("Linen: after a failure in the other house, Try again never brings back the first house's sheet", async () => {
    const one = h.lodges[0] as { id: string };
    h.lodges = [one, { ...one, id: "b", name: "Connolly", short_name: "Connolly" }];
    const seen: unknown[] = [];
    const { supabase } = await import("@/lib/supabase");
    const real = supabase.rpc;
    const spy = vi.spyOn(supabase, "rpc").mockImplementation(((n: string, a: Record<string, unknown>) => {
      if (n === "open_linen_week") return Promise.resolve({ data: a.p_lodge === "a" ? "week-a" : "week-b", error: null });
      if (n === "linen_sheet") seen.push(a.p_week);
      return (real as unknown as (n: string) => unknown)(n);
    }) as never);
    try {
      open(<ActiveLodgeProvider><ScopeSelect /><Linen /></ActiveLodgeProvider>);
      await waitFor(() => expect(seen).toContain("week-a"));
      h.fails = (n) => n === "linen_weeks_list";
      fireEvent.click(screen.getByRole("button", { name: /Active house/ }));
      fireEvent.click(screen.getByRole("option", { name: "Connolly" }));
      expect(await screen.findByText(TEXT)).toBeTruthy();
      h.fails = () => false; seen.length = 0;
      retry();
      await recovered();
      await waitFor(() => expect(seen).toContain("week-b"));
      expect(seen).not.toContain("week-a");
    } finally { spy.mockRestore(); h.lodges = [one]; }
  });
  it("Dinner drops the closing notice of the other day when the new day fails", async () => {
    h.rows = { dinner_summary: [{ closed_at: "2026-12-28T21:00:00Z", leftovers: 7, packaged: 0 }] };
    open(<Dinner />);
    await waitFor(() => expect(document.querySelector(".notice-success")).not.toBeNull());
    h.fails = (n) => n.startsWith("dinner");
    fireEvent.change(document.querySelector('input[type="date"]')!, { target: { value: "2026-12-20" } });
    expect(await screen.findByText(TEXT)).toBeTruthy();
    expect(document.querySelector(".notice-success")).toBeNull();
  });
  it("Roster drops the uncovered shifts of the other week when the new week fails", async () => {
    h.rows = { coverage_gaps: [{ lodge_id: "a", lodge_code: "AMIENS", kind: "day", starts_at: "2026-12-28T07:00:00Z", ends_at: "2026-12-28T19:00:00Z" }] };
    open(<Rota />);
    await screen.findByText(/below minimum cover/);
    h.fails = (n) => n === "rota_shifts";
    fireEvent.click(document.querySelector(".page-header button")!);
    expect(await screen.findByText(TEXT)).toBeTruthy();
    expect(screen.queryByText(/below minimum cover/)).toBeNull();
  });
  it.each<[string, ReactElement]>([["Warnings", <Warnings />], ["Laundry", <Laundry />], ["Absences", <Absences />], ["Seen", <Seen />]])("%s says so when the residents of the house fail", async (_n, page) => {
    h.fails = (n) => n === "bed_occupancy";
    open(page);
    if (_n === "Seen") fireEvent.click(await screen.findByRole("button", { name: /Seen at/ }));
    expect(await screen.findByText(TEXT)).toBeTruthy();
    h.fails = () => false;
    retry();
    await recovered();
  });
  it("Try again shows it is working until the answer comes", async () => {
    h.fails = () => true;
    open(<Seen />);
    await screen.findAllByText(TEXT);
    const b = screen.getAllByRole<HTMLButtonElement>("button", { name: "Try again" }).at(-1)!;
    fireEvent.click(b);
    expect(b.disabled || !b.isConnected).toBe(true);
    await waitFor(() => expect(screen.getAllByRole<HTMLButtonElement>("button", { name: "Try again" }).every((x) => !x.disabled)).toBe(true));
  });
});
