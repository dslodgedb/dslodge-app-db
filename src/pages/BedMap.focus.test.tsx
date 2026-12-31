// @vitest-environment jsdom
// Bed map aberto por um vínculo do Handover (#1A, #Room 4): mostra o lugar, sem abrir nada.
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const place = (lodge: string, room: string, bed: string) => ({ lodge_id: lodge, lodge_code: lodge, room_id: `r${room}`, room_kind: "room", room_code: room, room_sort: 1, bed_id: `b${bed}`, bed_number: 1, bed_label: bed, bed_status: "in_use", stay_id: null, stay_status: null, resident_id: null, first_name: null, last_name: null });
const ALL = [place("a", "1", "1A"), place("a", "4", "4A"), place("c", "9", "9A")];
let offline = false;
vi.mock("@/lib/supabase", () => ({
  supabaseConfigured: true,
  supabase: { from: () => {
    const where: [string, unknown][] = [];
    const q: Record<string, unknown> = { select: () => q, order: () => q, limit: () => q, eq: (k: string, v: unknown) => { where.push([k, v]); return q; } };
    q.then = (ok: (v: unknown) => void) => ok(offline && !where.some(([k]) => k === "lodge_id") ? { data: null, error: { message: "offline" } }
      : { data: ALL.filter((b) => where.every(([k, v]) => (b as Record<string, unknown>)[k] === v)), error: null });
    return q;
  } },
}));
vi.mock("@/auth/AuthProvider", () => ({
  useAuth: () => ({ lodges: [{ id: "a", code: "AMIENS", name: "Amiens St." }, { id: "c", code: "CONNOLLY", name: "Connolly" }], post: null, staff: { id: "me" }, isManagement: true, canWriteLodge: () => true }),
}));

import { I18nProvider } from "@/i18n";
import { ActiveLodgeProvider } from "@/lib/activeLodge";
import { ScopeSelect } from "@/components/ScopeSelect";
import { BedMap } from "./BedMap";

const scroll = vi.fn();
beforeEach(() => { offline = false; Element.prototype.scrollIntoView = scroll; });
afterEach(() => { cleanup(); scroll.mockClear(); });
const open = (url: string) => render(<I18nProvider><MemoryRouter initialEntries={[url]}><ActiveLodgeProvider><ScopeSelect /><BedMap /></ActiveLodgeProvider></MemoryRouter></I18nProvider>);

describe("Bed map a partir de um vínculo", () => {
  it("/beds?bed= opens the right house, scrolls to the bed and highlights it", async () => {
    open("/beds?bed=b9A");
    const li = (await screen.findByText("9A")).closest("li")!;
    await waitFor(() => expect(li.className).toContain("is-linked"));
    expect(scroll).toHaveBeenCalledTimes(1);
    expect(scroll.mock.contexts[0]).toBe(li);
    expect(document.activeElement).toBe(li);
    expect(document.querySelectorAll(".is-linked")).toHaveLength(1);
  });
  it("/beds?room= highlights the whole room", async () => {
    open("/beds?room=r4");
    const card = (await screen.findByText("Room 4")).closest("article")!;
    await waitFor(() => expect(card.className).toContain("is-linked"));
  });
  it("the link does not open any dialog and does not admit anyone", async () => {
    open("/beds?bed=b1A");
    await waitFor(() => expect(scroll).toHaveBeenCalled());
    expect(document.querySelector("dialog")).toBeNull();
  });
  it("after the link, the other house can still be chosen", async () => {
    open("/beds?bed=b9A");
    await waitFor(() => expect(scroll).toHaveBeenCalled());
    fireEvent.click(screen.getByRole("button", { name: /Active house/ }));
    fireEvent.click(screen.getByRole("option", { name: /Amiens/ }));
    expect(await screen.findByText("4A")).toBeTruthy();
    expect(screen.queryByText("9A")).toBeNull();
  });
  it("a bed that no longer exists says so and shows the map", async () => {
    open("/beds?bed=gone");
    expect(await screen.findByText("This room or bed is not on the map any more.")).toBeTruthy();
    expect(screen.getByText("1A")).toBeTruthy();
  });
  it("a failed search does not say that the bed is gone", async () => {
    offline = true;
    open("/beds?bed=b9A");
    expect(await screen.findByText("1A")).toBeTruthy();
    expect(screen.queryByText("This room or bed is not on the map any more.")).toBeNull();
    expect(screen.getByRole("alert")).toBeTruthy();
  });
});
