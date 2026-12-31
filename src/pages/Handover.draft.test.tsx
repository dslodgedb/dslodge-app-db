// @vitest-environment jsdom
// O que está sendo escrito no Handover não se perde ao sair da tela, e nunca passa por texto de outra pessoa.
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ lodge: "a", shift: null as string | null, fail: false, hold: null as Promise<void> | null, rpc: [] as [string, Record<string, unknown>][] }));
vi.mock("@/auth/AuthProvider", () => {
  const auth = { staff: { id: "station-a", role: "station" }, isStation: true, isManagement: false, serverOffsetMs: 0, canWriteLodge: () => true, lodges: [{ id: "a", code: "AMIENS", name: "Amiens St.", short_name: "Amiens" }, { id: "b", code: "CONNOLLY", name: "Connolly", short_name: "Connolly" }] };
  return { useAuth: () => auth };
});
vi.mock("@/lib/activeLodge", () => ({ useActiveLodge: () => ({ activeId: h.lodge, setActiveId: () => {}, lodge: null }), useLodgeState: () => [h.lodge, () => {}] }));
vi.mock("@/lib/supabase", () => {
  const people = [["ana", "Ana Lima"], ["ben", "Ben Ryan"], ["cara", "Cara Daly"]].map(([id, full_name]) => ({ id, full_name, display_name: null, role: "porter", active: true }));
  const TABLES: Record<string, () => unknown[]> = {
    staff: () => people,
    handover_tags: () => [{ id: "t1", code: "x", label: "Delivery", color: "blue", sort_order: 1, visible: true, notify_default: false }],
    handover_shifts: () => (h.shift ? [{ id: "sh", staff_id: h.shift, opened_at: "2026-12-28T07:00:00Z" }] : []),
  };
  const query = (table: string) => {
    let fn = "";
    const q: unknown = new Proxy({}, { get: (_x, k) => {
      if (k === "then") return (ok: (v: unknown) => void) => Promise.resolve({ data: table === "handover_shifts" && fn === "float" ? [] : TABLES[table]?.() ?? [], error: null }).then(ok);
      if (k === "maybeSingle" || k === "single") return () => Promise.resolve({ data: { report_code: "AMS261228001" }, error: null });
      return (c: string, v: string) => { if (k === "eq" && c === "function") fn = v; return q; };
    } });
    return q;
  };
  const rpc = async (name: string, args: Record<string, unknown>) => {
    h.rpc.push([name, args]);
    if (name === "add_handover_note") { if (h.hold) await h.hold; return h.fail ? { data: null, error: { message: "Failed to fetch" } } : { data: "e1", error: null }; }
    return { data: name === "round_slots" || name === "handover.late_reasons" ? [] : null, error: null };
  };
  const channel = { on: () => channel, subscribe: () => channel };
  return { supabaseConfigured: true, supabase: { from: query, rpc, channel: () => channel, removeChannel: () => undefined } };
});

import { ToastProvider } from "@/components/Toast";
import { I18nProvider } from "@/i18n";
import { clearAllDrafts, readDraft, writeDraft, type HandoverDraft } from "@/lib/handoverDraft";
import { Handover } from "./Handover";

const draft: HandoverDraft = { body: "Tap dripping", picked: [], tags: ["t1"], coAuthors: ["cara"], filledBy: null, occurredAt: "2026-12-28T10:15:00.000Z", reason: "", shiftStaff: "ana", savedAt: "2026-12-28T10:16:00Z" };
beforeAll(() => {
  HTMLDialogElement.prototype.showModal = function () { this.setAttribute("open", ""); };
  HTMLDialogElement.prototype.close = function () { this.removeAttribute("open"); };
});
beforeEach(() => { sessionStorage.clear(); Object.assign(h, { lodge: "a", shift: "ana", fail: false, hold: null, rpc: [] }); });
afterEach(() => { cleanup(); vi.restoreAllMocks(); });
const page = () => <I18nProvider><ToastProvider><MemoryRouter initialEntries={["/handover"]}><Handover /></MemoryRouter></ToastProvider></I18nProvider>;
async function open(shift: string | null = h.shift) { h.shift = shift; const r = render(page()); await screen.findByLabelText("Narrative"); await act(async () => { await new Promise((ok) => setTimeout(ok, 30)); }); return r; }
const field = () => screen.getByLabelText<HTMLTextAreaElement>("Narrative");
const type = (text: string) => fireEvent.change(field(), { target: { value: text } });
const tag = () => document.querySelector<HTMLButtonElement>(".composer .tag-chips button")!;
const posted = () => h.rpc.filter(([n]) => n === "add_handover_note").map(([, a]) => a);

it("leaving the page and coming back keeps text, tags and author, even right after typing", async () => {
  const { unmount } = await open();
  type("Boiler noise");
  fireEvent.click(tag());
  unmount(); // antes dos 400 ms
  await open();
  expect(field().value).toBe("Boiler noise");
  expect(tag().getAttribute("aria-pressed")).toBe("true");
});
it("restores links, colleagues and the time of the event into what is saved", async () => {
  writeDraft("station-a", "a", { ...draft, body: "Spoke to @Ana Lima", picked: [{ kind: "@", label: "Ana Lima", target: { staff_id: "ana" } }], occurredAt: new Date(Date.now() + 60_000).toISOString() });
  const at = readDraft("station-a", "a")!.occurredAt!;
  await open();
  fireEvent.click(screen.getByRole("button", { name: "Save entry" }));
  await waitFor(() => expect(posted()).toHaveLength(1));
  expect(posted()[0]).toMatchObject({ p_body: "Spoke to @Ana Lima", p_mentions: [{ staff_id: "ana" }], p_tags: ["t1"], p_co_authors: ["cara"], p_filled_by: "ana", p_occurred_at: at });
});
it("says Draft saved once it is on the device", async () => {
  await open();
  expect(screen.queryByText("Draft saved")).toBeNull();
  type("Boiler noise");
  expect(await screen.findByText("Draft saved")).toBeTruthy();
  type("");
  await waitFor(() => expect(readDraft("station-a", "a")).toBeNull());
  expect(screen.queryByText("Draft saved")).toBeNull();
});
it("Amiens text never shows in Connolly; each house has its own draft", async () => {
  const r = await open();
  type("Amiens only");
  h.lodge = "b"; r.rerender(page());
  await act(async () => { await new Promise((ok) => setTimeout(ok, 30)); });
  expect(field().value).toBe("");
  expect(readDraft("station-a", "b")).toBeNull();
  h.lodge = "a"; r.rerender(page());
  await waitFor(() => expect(field().value).toBe("Amiens only"));
});
it("a failed save keeps text and draft; a successful one clears both", async () => {
  h.fail = true;
  await open();
  type("Boiler noise");
  fireEvent.click(screen.getByRole("button", { name: "Save entry" }));
  await waitFor(() => expect(readDraft("station-a", "a")?.body).toBe("Boiler noise"));
  expect(field().value).toBe("Boiler noise");
  h.fail = false;
  fireEvent.click(screen.getByRole("button", { name: "Save entry" }));
  await waitFor(() => expect(field().value).toBe(""));
  expect(readDraft("station-a", "a")).toBeNull();
});
it("leaving while it is being saved does not bring the text back to be posted twice", async () => {
  let done = () => {};
  h.hold = new Promise<void>((ok) => { done = ok; });
  const { unmount } = await open();
  type("Boiler noise");
  fireEvent.click(screen.getByRole("button", { name: "Save entry" }));
  unmount();
  await open();
  expect(field().value).toBe("");
  await act(async () => { done(); });
  expect(readDraft("station-a", "a")).toBeNull();
});
it("a save that fails after leaving is offered back, not lost", async () => {
  let done = () => {};
  h.hold = new Promise<void>((ok) => { done = ok; });
  h.fail = true;
  const { unmount } = await open();
  type("Boiler noise");
  fireEvent.click(screen.getByRole("button", { name: "Save entry" }));
  unmount();
  await open();
  await act(async () => { done(); });
  fireEvent.click(await screen.findByRole("button", { name: "Restore" }));
  expect(field().value).toBe("Boiler noise");
});
it("the author chosen by hand stays for the next entry, but never the author of a restored one", async () => {
  const pick = (name: string) => { fireEvent.click(document.querySelector(".composer-bar button")!); fireEvent.click([...document.querySelectorAll(".composer .staff-options li")].find((x) => x.textContent!.includes(name))!); };
  const save = async (text: string, n: number) => { type(text); fireEvent.click(screen.getByRole("button", { name: "Save entry" })); await waitFor(() => expect(posted()).toHaveLength(n)); await waitFor(() => expect(field().value).toBe("")); };
  await open("ben");
  pick("Cara Daly");
  await save("one", 1); await save("two", 2);
  expect(posted().map((x) => x.p_filled_by)).toEqual(["cara", "cara"]);
  cleanup();
  writeDraft("station-a", "a", { ...draft, occurredAt: null, savedAt: new Date(Date.now() + 60_000).toISOString() });
  await open("ben");
  fireEvent.click(screen.getByRole("button", { name: "Restore" }));
  fireEvent.click(screen.getByRole("button", { name: "Save entry" }));
  await waitFor(() => expect(posted()).toHaveLength(3));
  await waitFor(() => expect(field().value).toBe(""));
  await save("four", 4);
  expect(posted().slice(2).map((x) => x.p_filled_by)).toEqual(["ana", "ben"]);
});
it("a restored entry keeps the time it was written, not the time of Restore", async () => {
  const savedAt = new Date(Date.now() + 60_000).toISOString();
  writeDraft("station-a", "a", { ...draft, occurredAt: null, savedAt });
  await open("ben");
  fireEvent.click(screen.getByRole("button", { name: "Restore" }));
  fireEvent.click(screen.getByRole("button", { name: "Save entry" }));
  await waitFor(() => expect(posted()).toHaveLength(1));
  expect(posted()[0].p_occurred_at).toBe(savedAt);
});
it("restoring an entry from an earlier shift asks for the late reason", async () => {
  writeDraft("station-a", "a", { ...draft, occurredAt: null, savedAt: new Date(Date.now() - 864e5).toISOString() });
  await open("ben");
  fireEvent.click(screen.getByRole("button", { name: "Restore" }));
  expect((screen.getByRole("button", { name: "Save entry" }) as HTMLButtonElement).disabled).toBe(true);
});
it("a send that fails after the shift was handed over is offered, not left for the next person to sign", async () => {
  let done = () => {};
  h.hold = new Promise<void>((ok) => { done = ok; });
  h.fail = true;
  await open("ana");
  type("Ana was here");
  fireEvent.click(screen.getByRole("button", { name: "Save entry" }));
  h.shift = "ben";
  fireEvent.click(screen.getAllByRole("button", { name: "Hand Over Shift" })[0]);
  fireEvent.click(document.querySelector("dialog .primary")!);
  await screen.findByText((_, el) => el?.className === "shift-name" && el.textContent!.includes("Ben Ryan"));
  await act(async () => { done(); });
  expect(await screen.findByText("There is an unsaved entry from another shift.")).toBeTruthy();
  expect(field().value).toBe("");
});
it("Discard draft asks first, then clears", async () => {
  await open();
  type("Boiler noise");
  fireEvent.click(await screen.findByRole("button", { name: "Discard draft" }));
  expect(field().value).toBe("Boiler noise");
  fireEvent.click(screen.getByRole("button", { name: "Discard" }));
  expect(field().value).toBe("");
  expect(readDraft("station-a", "a")).toBeNull();
});
it("a draft from another person's shift is offered, not filled in, and keeps its author", async () => {
  writeDraft("station-a", "a", draft);
  await open("ben");
  expect(await screen.findByText("There is an unsaved entry from another shift.")).toBeTruthy();
  expect(screen.getByRole("tab", { name: "New entry · Unsaved" })).toBeTruthy(); // no celular o editor está escondido
  expect(field().value).toBe("");
  fireEvent.click(screen.getByRole("button", { name: "Restore" }));
  expect(field().value).toBe("Tap dripping");
  expect(screen.queryByText("There is an unsaved entry from another shift.")).toBeNull();
  // é de uma data anterior: pede o motivo do atraso, mas a autoria é de quem escreveu
  await waitFor(() => expect(readDraft("station-a", "a")?.filledBy).toBe("ana"));
});
it("writing something new does not lose the offered draft, and restoring it does not lose the new text", async () => {
  writeDraft("station-a", "a", draft);
  const first = await open("ben");
  type("Ben's own note");
  first.unmount();
  await open("ben");
  expect(field().value).toBe("Ben's own note");
  fireEvent.click(screen.getByRole("button", { name: "Restore" }));
  expect(field().value).toBe("Tap dripping");
  fireEvent.click(screen.getByRole("button", { name: "Restore" }));
  expect(field().value).toBe("Ben's own note");
});
it("a new shift starting with the page open does not inherit the previous person's text", async () => {
  await open("ana");
  type("Ana was here");
  h.shift = "ben";
  fireEvent.click(screen.getAllByRole("button", { name: "Hand Over Shift" })[0]);
  fireEvent.click(document.querySelector("dialog .primary")!);
  expect(await screen.findByText("There is an unsaved entry from another shift.")).toBeTruthy();
  expect(field().value).toBe("");
});
it("signing out clears the draft and the closing page does not write it back", async () => {
  const { unmount } = await open();
  type("Boiler noise");
  clearAllDrafts();
  unmount();
  expect(Object.keys(sessionStorage).filter((k) => k.startsWith("handover.draft"))).toEqual([]);
});
it("offline says the text is kept, and the notice goes when the connection is back", async () => {
  await open();
  const text = "You are offline. Your text is kept on this device until you save it.";
  expect(screen.queryByText(text)).toBeNull();
  vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
  act(() => { window.dispatchEvent(new Event("offline")); });
  expect(screen.getByText(text)).toBeTruthy();
  type("Boiler noise");
  expect((screen.getByRole("button", { name: "Save entry" }) as HTMLButtonElement).disabled).toBe(false);
  vi.spyOn(navigator, "onLine", "get").mockReturnValue(true);
  act(() => { window.dispatchEvent(new Event("online")); });
  expect(screen.queryByText(text)).toBeNull();
});
it("when the browser blocks storage, typing still works and Draft saved is not shown", async () => {
  vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new Error("quota"); });
  await open();
  type("Boiler noise");
  await act(async () => { await new Promise((ok) => setTimeout(ok, 500)); });
  expect(field().value).toBe("Boiler noise");
  expect(screen.queryByText("Draft saved")).toBeNull();
});
