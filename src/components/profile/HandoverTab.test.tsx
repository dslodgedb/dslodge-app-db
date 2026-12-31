// @vitest-environment jsdom
// Handover no perfil: registros inteiros, busca em todas as páginas e recorte por estadia.
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { useState } from "react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

let links: Record<string, unknown>[] = [];
vi.mock("@/lib/supabase", () => ({ supabaseConfigured: true, supabase: { from: () => { const q: Record<string, unknown> = {}; for (const m of ["select", "in", "order"]) q[m] = () => q; q.then = (r: (v: unknown) => void) => r({ data: links, error: null }); return q; } } }));
import { I18nProvider } from "@/i18n";
import { HandoverTab } from "./HandoverTab";
import type { ProfileEntry, StayEpisode } from "./types";

const entry = (id: string, at: string, over: Partial<ProfileEntry> = {}): ProfileEntry => ({ id, kind: "note", body: `Text ${id}`, occurred_at: at, status: "active", lodge_id: "a", report_code: `AMS26121700${id}`, ...over });
const bed = (id: string, lodge_id: string, from: string, to: string | null) => ({ id, lodge_id, bed_label: "1A", admitted_at: from, ended_at: to });
const episode = (id: string, lodge: string, from: string, to: string | null) => ({ id, since: from, bedSince: from, endedAt: to, current: !to, beds: [bed(id, lodge, from, to)] }) as unknown as StayEpisode;
const EPISODES = [episode("s2", "b", "2026-12-10T12:00:00Z", null), episode("s1", "a", "2026-03-01T12:00:00Z", "2026-04-01T12:00:00Z")];
let pages: (ProfileEntry[] | "fail")[];
function Host({ first }: { first: ProfileEntry[] }) {
  const [s, set] = useState({ list: first, hasMore: pages.length > 0, busy: false, failed: false });
  const load = () => {
    set((x) => ({ ...x, busy: true, failed: false }));
    void Promise.resolve().then(() => { const p = pages.shift(); set((x) => (p === "fail" || !p ? { ...x, busy: false, failed: true } : { list: [...x.list, ...p], hasMore: pages.length > 0, busy: false, failed: false })); });
  };
  return <HandoverTab handover={{ ...s, load }} episodes={EPISODES} houseName={(id) => (id === "a" ? "Amiens" : "Connolly")} />;
}
const show = (first: ProfileEntry[]) => render(<I18nProvider><MemoryRouter><Host first={first} /></MemoryRouter></I18nProvider>);
const search = (v: string) => fireEvent.change(screen.getByRole("searchbox", { name: "Search handover entries" }), { target: { value: v } });
const texts = () => screen.queryAllByRole("listitem").map((li) => li.querySelector("p.timeline-text")!.textContent);
beforeEach(() => { pages = []; links = []; });
afterEach(cleanup);

it("each entry shows date, time, code, type, full text and Open entry", () => {
  show([entry("3", "2026-12-17T16:20:00Z", { kind: "maintenance", body: "Lamp replaced.\nAll good." })]);
  const li = screen.getByRole("listitem");
  for (const s of ["17 Dec 2026", "16:20", "AMS261217003", "Maintenance"]) expect(within(li).getByText(s)).toBeTruthy();
  expect(texts()).toEqual(["Lamp replaced.\nAll good."]);
  expect(within(li).getByRole("link", { name: /Open entry/ }).getAttribute("href")).toBe("/handover?code=AMS261217003");
});
it("search and filters read every earlier page before saying No entries match", async () => {
  pages = [[entry("4", "2026-12-12T10:00:00Z")], [entry("5", "2026-12-11T10:00:00Z", { body: "Boiler checked" })]];
  show([entry("3", "2026-12-17T16:20:00Z")]);
  search("boiler");
  expect(screen.queryByText("No entries match.")).toBeNull();
  await waitFor(() => expect(texts()).toEqual(["Boiler checked"]));
  expect(pages).toHaveLength(0);
  search("nothing like it");
  expect(await screen.findByText("No entries match.")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Clear all" }));
  expect(texts()).toHaveLength(3);
});
it("Filter narrows by type", () => {
  show([entry("3", "2026-12-17T16:20:00Z"), entry("4", "2026-12-16T16:20:00Z", { kind: "warning", body: "Noise" })]);
  fireEvent.click(screen.getByRole("button", { name: "Filter" }));
  fireEvent.change(screen.getByLabelText("Type"), { target: { value: "warning" } });
  expect(texts()).toEqual(["Noise"]);
});
it("All stays filters by one stay, using its house and dates", () => {
  show([entry("1", "2026-12-17T16:20:00Z", { lodge_id: "b", body: "now" }), entry("2", "2026-12-17T10:00:00Z", { body: "other house" }), entry("3", "2026-04-01T18:00:00Z", { body: "last day" }), entry("4", "2026-02-10T10:00:00Z", { body: "before" })]);
  const stays = screen.getByLabelText("Stay") as HTMLSelectElement;
  expect([...stays.options].map((o) => o.textContent)).toEqual(["All stays", "Connolly · 10 Dec 2026 – today", "Amiens · 01 Mar 2026 – 01 Apr 2026"]);
  fireEvent.change(stays, { target: { value: "s2" } });
  expect(texts()).toEqual(["now"]);
  fireEvent.change(stays, { target: { value: "s1" } });
  expect(texts()).toEqual(["last day"]);
});
it("two entries about the same event stay separate; two mentions in one entry show once", async () => {
  const link = { entry_id: "1", resident_id: null, staff_id: null, room_id: null, bed_id: "b1", ref_entry_id: null, label: "1A" };
  links = [link, { ...link }];
  show([entry("1", "2026-12-17T16:20:00Z", { body: "Lamp" }), entry("2", "2026-12-17T16:20:00Z", { body: "Lamp" })]);
  expect(texts()).toEqual(["Lamp", "Lamp"]);
  expect(await screen.findAllByRole("link", { name: "Bed 1A" })).toHaveLength(1);
});
it("a failure while reading earlier pages says the search is incomplete", async () => {
  pages = ["fail", [entry("5", "2026-12-11T10:00:00Z", { body: "Boiler checked" })]];
  show([entry("3", "2026-12-17T16:20:00Z")]);
  search("boiler");
  expect(await screen.findByText("The search is incomplete: earlier entries could not be loaded.")).toBeTruthy();
  expect(screen.queryByText("No entries match.")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Try again" }));
  await waitFor(() => expect(texts()).toEqual(["Boiler checked"]));
});
