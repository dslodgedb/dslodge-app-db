// @vitest-environment jsdom
// Handover em duas colunas: turno, Welfare Checks, registros com busca única e editor ao lado.
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";

const LODGE = { id: "a", code: "AMIENS", name: "Amiens St.", short_name: "Amiens" };
let tables: Record<string, unknown[]> = {}, answers: Record<string, unknown> = {};
const calls: [string, Record<string, unknown>][] = [];
vi.mock("@/auth/AuthProvider", () => ({ useAuth: () => ({ staff: { id: "me", role: "station" }, lodges: [LODGE], post: null, isStation: true, isManagement: false, serverOffsetMs: 0, canWriteLodge: () => true }) }));
vi.mock("@/lib/supabase", () => {
  const from = (table: string) => {
    const eq: Record<string, unknown> = {};
    const q: Record<string, unknown> = { then: (ok: (v: unknown) => void) => ok({ data: (tables[table] ?? []).filter((r) => table !== "handover_shifts" || (r as { fn: string }).fn === eq.function), error: null }) };
    for (const m of ["select", "neq", "or", "in", "order", "limit", "is", "lte", "gt", "gte", "lt"]) q[m] = () => q;
    q.eq = (k: string, v: unknown) => { eq[k] = v; return q; };
    return q;
  };
  return { supabaseConfigured: true, supabase: { from, rpc: async (n: string, a: Record<string, unknown>) => { calls.push([n, a]); return { data: answers[n] ?? null, error: null }; } } };
});
import { I18nProvider } from "@/i18n";
import { Handover } from "./Handover";

const note = { id: "n1", lodge_id: "a", kind: "note", body: "Tap drips", occurred_at: "2026-12-28T00:30:00Z", operational_day: "2026-12-27", round_slot: null, author_id: "ana", filled_by: null, late_reason: null, status: "active", void_reason: null, version: 1 };
beforeAll(() => {
  HTMLDialogElement.prototype.showModal = function () { this.setAttribute("open", ""); };
  HTMLDialogElement.prototype.close = function () { this.removeAttribute("open"); };
});
beforeEach(() => {
  sessionStorage.clear();
  calls.length = 0;
  vi.useFakeTimers({ toFake: ["Date", "setInterval", "clearInterval"], now: new Date("2026-12-28T01:15:00Z") });
  tables = {
    staff: [{ id: "ana", full_name: "Ana Lima", display_name: null, role: "porter" }, { id: "rui", full_name: "Rui Costa", display_name: null, role: "porter" }],
    handover_entries: [note],
    handover_shifts: [{ fn: "office", id: "s1", staff_id: "ana", opened_at: "2026-12-27T19:00:00Z" }, { fn: "float", id: "s2", staff_id: "rui", opened_at: "2026-12-27T19:00:00Z" }],
    handover_tags: ["Incident", "Health", "Damage", "Delivery", "Visitor", "Other"].map((label, i) => ({ id: `t${i}`, code: label.toLowerCase(), label, color: "blue", sort_order: i, visible: true, notify_default: false })),
  };
  answers = { round_slots: ["08:00", "10:00", "12:00", "14:00", "16:00", "18:00", "20:00", "22:00", "00:00", "02:00", "04:00", "06:00"], param_value: ["forgot"] };
});
afterEach(() => { cleanup(); vi.useRealTimers(); });
const show = (url = "/handover") => render(<I18nProvider><MemoryRouter initialEntries={[url]}><Handover /></MemoryRouter></I18nProvider>);
const search = () => screen.getByRole("searchbox", { name: "Search entries or report code" });

it("at 01:15 on 28/12 the page says Handover · 28 Dec and Operational day · 27 Dec", async () => {
  show();
  expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Handover · 28 Dec");
  expect(screen.getByText("Operational day · 27 Dec")).toBeTruthy();
  await screen.findByText("Tap drips");
});
it("the shift strip shows Office and Float with Hand Over Shift and End Float", async () => {
  show();
  const strip = await screen.findByRole("group", { name: "Shifts" });
  expect((await within(strip).findByLabelText("Office shift")).textContent).toMatch(/Office.*Ana Lima.*since 19:00.*Hand Over Shift/);
  expect((await within(strip).findByLabelText("Float shift")).textContent).toMatch(/Float.*Rui Costa.*End Float/);
});
it("with no shift open, Open shift asks who and since when, starting with the Roster", async () => {
  tables.handover_shifts = [];
  tables.rota_shifts = [{ id: "r", staff_id: "ana", function: "office", lodge_id: "a", started_at: "2026-12-27T19:00:00Z", ends_at: "2026-12-28T07:00:00Z", staff: { full_name: "Ana Lima", display_name: null } }];
  show();
  fireEvent.click(await screen.findByRole("button", { name: "Open shift" }));
  const dialog = await screen.findByRole("dialog");
  expect((within(dialog).getByLabelText("Incoming staff member") as HTMLSelectElement).value).toBe("ana");
  expect(within(dialog).getByLabelText("Start time")).toBeTruthy();
  fireEvent.click(within(dialog).getByRole("button", { name: "Open shift" }));
  await waitFor(() => expect(calls.find(([n]) => n === "open_handover_shift")?.[1]).toMatchObject({ p_lodge: "a", p_staff: "ana", p_function: "office" }));
});
it("Welfare Checks show this shift; Full day shows all twelve", async () => {
  tables.handover_entries = [{ ...note, id: "r1", kind: "round", body: "Welfare Check Done", round_slot: "20:00", occurred_at: "2026-12-27T20:02:00Z" }];
  show();
  const strip = await screen.findByRole("region", { name: "Welfare checks" });
  const slots = () => [...strip.querySelectorAll(".round-chip")].map((b) => b.textContent!.trim().slice(0, 5));
  await waitFor(() => expect(slots()).toEqual(["20:00", "22:00", "00:00", "02:00", "04:00", "06:00"]));
  await waitFor(() => expect(within(strip).getByRole("button", { name: /20:00.*done/ })).toHaveProperty("disabled", true));
  expect(within(strip).getByRole("button", { name: /22:00.*Late/ })).toBeTruthy();
  expect(within(strip).getByRole("button", { name: /02:00.*Next/ })).toBeTruthy();
  fireEvent.click(within(strip).getByRole("button", { name: /^Full day/ }));
  expect(slots()).toHaveLength(12);
});
it("typing a report code opens it, leaving other filters behind; other text searches the entries", async () => {
  answers.report_by_code = { entry_id: "n1", lodge_id: "a", operational_day: "2026-12-27" };
  answers.search_handover = [{ ...note, body: "Boiler checked" }];
  show("/handover?kind=note");
  fireEvent.change(search(), { target: { value: "boiler" } });
  expect(await screen.findByText("Boiler checked")).toBeTruthy();
  fireEvent.change(search(), { target: { value: "ams261228001" } });
  expect(await screen.findByText("Tap drips")).toBeTruthy();
  await waitFor(() => expect(document.querySelector(".is-highlighted")).toBeTruthy());
  expect(calls.some(([n, a]) => n === "report_by_code" && a.p_code === "AMS261228001")).toBe(true);
  await waitFor(() => expect((search() as HTMLInputElement).value).toBe(""));
  expect(screen.getByRole("button", { name: "Filter" })).toBeTruthy();
});
it("a code that does not exist says so", async () => {
  show();
  fireEvent.change(search(), { target: { value: "AMS261228999" } });
  expect((await screen.findByRole("alert")).textContent).toBe("No report with that code.");
});
it("Filter holds type, tags, author, resident, shift, dates and voided, with a count of active filters", async () => {
  show("/handover?kind=note&fn=office");
  const button = await screen.findByRole("button", { name: "Filter (2)" });
  fireEvent.click(button);
  const panel = within(document.querySelector<HTMLElement>(".filter-panel")!);
  for (const l of ["Type", "Author", "Resident", "Shift", "From", "To", "Voided entries"]) expect(panel.getByLabelText(l)).toBeTruthy();
  expect(panel.getByRole("group", { name: "Tag" })).toBeTruthy();
});
it("on a phone, switching between Entries and New entry keeps the text", async () => {
  const { container } = show();
  await screen.findByText("Tap drips");
  const view = () => container.querySelector(".handover-cols")!.getAttribute("data-view");
  expect(view()).toBe("entries");
  fireEvent.click(screen.getByRole("tab", { name: "New entry" }));
  expect(view()).toBe("new");
  fireEvent.change(screen.getByLabelText("Narrative"), { target: { value: "Half written" } });
  fireEvent.click(screen.getByRole("tab", { name: "Entries" }));
  fireEvent.click(screen.getByRole("tab", { name: /^New entry/ }));
  expect((screen.getByLabelText("Narrative") as HTMLTextAreaElement).value).toBe("Half written");
  cleanup();
  const again = show("/handover?new=1");
  expect(again.container.querySelector(".handover-cols")!.getAttribute("data-view")).toBe("new");
});
it("New Maintenance Request, New Warning, colleagues, late reason and all tags are still in the editor", async () => {
  const { container } = show();
  const form = container.querySelector<HTMLElement>(".composer")!;
  for (const name of ["New Maintenance Request", "New Warning", "Save entry"]) expect(within(form).getByRole("button", { name })).toBeTruthy();
  expect(within(form).getByRole("button", { name: /Add colleague/ })).toBeTruthy();
  const tags = await within(form).findByRole("group", { name: "Tags" });
  expect(within(tags).queryByRole("button", { name: "Other" })).toBeNull();
  fireEvent.click(within(tags).getByRole("button", { name: "More (3)" }));
  fireEvent.click(within(tags).getByRole("button", { name: "Other" }));
  fireEvent.click(within(tags).getByRole("button", { name: "Fewer" }));
  expect(within(tags).getByRole("button", { name: "Other" }).getAttribute("aria-pressed")).toBe("true");
  fireEvent.change(form.querySelector('input[type="datetime-local"]')!, { target: { value: "2026-12-10T10:00" } });
  expect(within(form).getByLabelText("Reason for late entry")).toBeTruthy();
});
it("a voided entry keeps its reason and has no active highlight", async () => {
  tables.handover_entries = [{ ...note, body: "Told @Ana Lima", status: "voided", void_reason: "Wrong room" }];
  tables.handover_mentions = [{ entry_id: "n1", resident_id: null, staff_id: "ana", room_id: null, bed_id: null, ref_entry_id: null, label: null }];
  const { container } = show();
  expect(await screen.findByText("Voided: Wrong room")).toBeTruthy();
  expect(container.querySelector(".mention-hl")).toBeNull();
});
it("at midnight, an open page follows the new day and keeps the editor and its text", async () => {
  vi.setSystemTime(new Date("2026-12-27T23:59:30Z"));
  show();
  await screen.findByText("Tap drips");
  fireEvent.change(screen.getByLabelText("Narrative"), { target: { value: "Half written" } });
  await act(async () => { vi.advanceTimersByTime(60_000); });
  expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Handover · 28 Dec");
  expect((screen.getByRole("combobox", { name: "Narrative" }) as HTMLTextAreaElement).value).toBe("Half written");
});
it("a Welfare Check missed in the other shift is not hidden: Full day says how many are late", async () => {
  tables.handover_entries = ["08:00", "10:00", "12:00", "14:00", "16:00", "20:00", "22:00", "00:00"].map((s) => ({ ...note, id: `r${s}`, kind: "round", body: "Welfare Check Done", round_slot: s }));
  show();
  const strip = await screen.findByRole("region", { name: "Welfare checks" });
  const button = await within(strip).findByRole("button", { name: "Full day · 1 late" });
  fireEvent.click(button);
  expect(within(strip).getByRole("button", { name: /18:00.*Late/ })).toBeTruthy();
});
it("the New entry tab says when there is unsaved text", async () => {
  show();
  await screen.findByText("Tap drips");
  expect(screen.getByRole("tab", { name: "New entry" })).toBeTruthy();
  fireEvent.change(screen.getByLabelText("Narrative"), { target: { value: "Half written" } });
  expect(await screen.findByRole("tab", { name: "New entry · Unsaved" })).toBeTruthy();
  fireEvent.change(screen.getByLabelText("Narrative"), { target: { value: "" } });
  expect(await screen.findByRole("tab", { name: "New entry" })).toBeTruthy();
});
it("Type with another filter is asked of the server, and the count is of what is shown", async () => {
  answers.search_handover = [{ ...note, id: "m1", kind: "maintenance", body: "Boiler" }, { ...note, id: "x", body: "Other" }];
  show("/handover?kind=maintenance&from=2026-12-01");
  expect(await screen.findByText("Boiler")).toBeTruthy();
  expect(calls.find(([n]) => n === "search_handover")?.[1].p_kinds).toEqual(["maintenance"]);
  expect(document.querySelector(".entry-search [role=status]")!.textContent).toMatch(/^1\b/);
  cleanup();
  calls.length = 0;
  show("/handover?kind=warning&from=2026-12-01"); // um warning pode estar ligado a uma nota
  await waitFor(() => expect(calls.find(([n]) => n === "search_handover")?.[1].p_kinds).toBeNull());
});
it("a link to a report that cannot be found says so", async () => {
  show("/handover?code=CNL261228999");
  expect((await screen.findByRole("alert")).textContent).toBe("No report with that code.");
});
