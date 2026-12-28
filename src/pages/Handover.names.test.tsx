// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, expect, it, vi } from "vitest";
import { I18nProvider } from "@/i18n";
import { ToastProvider } from "@/components/Toast";
import { Handover } from "./Handover";

// Quem saiu da equipe ou da casa continua com nome nos registros antigos.
const { LODGE } = vi.hoisted(() => ({ LODGE: { id: "l1", code: "AMIENS", name: "Amiens St.", short_name: "Amiens" } }));
const at = new Date().toISOString();
const entry = { id: "e1", lodge_id: "l1", kind: "note", body: "Seen outside with a visitor", occurred_at: at, status: "active", recorded_at: at, created_at: at, operational_day: at.slice(0, 10), round_slot: null, author_id: "s1", filled_by: "s9", voided_at: null, version: 1 };
const active = { id: "s1", full_name: "Amiens Reception", display_name: null, role: "station", active: true };
const gone = { id: "s9", full_name: "Old Porter", display_name: null, role: "porter", active: false };
const alsoGone = { id: "s8", full_name: "Second Porter", display_name: null, role: "porter", active: false };

vi.mock("@/auth/AuthProvider", () => ({
  useAuth: () => ({ staff: { id: "s1", role: "station", home_lodge_id: "l1" }, lodges: [LODGE], canWriteLodge: () => true, isManagement: false, serverOffsetMs: 0 }),
}));
vi.mock("@/lib/useOccupancy", () => ({ useOccupancy: () => ({ beds: [], loading: false, error: null, reload: () => {} }) }));
vi.mock("@/lib/activeLodge", () => ({ useActiveLodge: () => ({ activeId: "l1", setActiveId: () => {}, lodge: LODGE }), useLodgeState: () => ["l1", () => {}] }));
vi.mock("@/lib/supabase", () => {
  const query = (table: string) => {
    const filters: [string, unknown][] = [];
    const rows = () => {
      const has = (c: string) => filters.some(([k]) => k === c);
      if (table === "handover_entries") return has("kind") || has("in:id") ? [] : [entry];
      if (table === "handover_mentions") return [{ entry_id: "e1", resident_id: "r9", staff_id: null, room_id: null, bed_id: null, ref_entry_id: null, label: null, residents: { first_name: "Former", last_name: "Resident" } }];
      if (table === "handover_entry_staff") return [{ entry_id: "e1", staff_id: "s8", position: 1 }];
      if (table === "staff") return has("active") ? [active] : [active, gone, alsoGone];
      return [];
    };
    const q: Record<string, unknown> = {
      maybeSingle: () => Promise.resolve({ data: null, error: null }),
      single: () => Promise.resolve({ data: null, error: null }),
      then: (ok: (v: unknown) => unknown, bad?: (e: unknown) => unknown) => Promise.resolve({ data: rows(), error: null }).then(ok, bad),
    };
    for (const m of ["select", "eq", "neq", "is", "gte", "lt", "lte", "gt", "order", "limit", "or", "not"]) q[m] = (c: string, v: unknown) => { if (m === "eq") filters.push([c, v]); return q; };
    q.in = (c: string, v: unknown) => { filters.push([`in:${c}`, v]); return q; };
    return q;
  };
  const channel = { on: () => channel, subscribe: () => channel };
  return { supabaseConfigured: true, supabase: { from: query, rpc: () => Promise.resolve({ data: null, error: null }), channel: () => channel, removeChannel: () => Promise.resolve() } };
});

afterEach(cleanup);

const page = () => render(<I18nProvider><ToastProvider><MemoryRouter initialEntries={["/handover"]}><Handover /></MemoryRouter></ToastProvider></I18nProvider>);

it("shows who signed even after they left the team", async () => {
  page();
  await screen.findByText("Seen outside with a visitor");
  expect(await screen.findByText("Old Porter")).toBeTruthy();
  expect(await screen.findByText(/with Second Porter/)).toBeTruthy();
});

it("shows the name of a former resident linked to the entry", async () => {
  page();
  expect((await screen.findByRole("link", { name: "@Former Resident" })).getAttribute("href")).toBe("/residents/r9");
});

it("does not offer people who left when choosing who is filling in", async () => {
  page();
  await screen.findByText("Old Porter");
  expect(screen.queryByRole("option", { name: "Old Porter" })).toBeNull();
});
