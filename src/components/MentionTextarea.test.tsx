// @vitest-environment jsdom
// Caixa de texto do Handover: menu de sugestões de pessoas (@), lugares (#) e reports (!).
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

let reports: unknown = [];
let reportsError: unknown = null;
let byCode: unknown = null;
const rpc = vi.fn(async (name: string, _args?: unknown) =>
  name === "recent_reports" ? { data: reports, error: reportsError } : { data: byCode, error: null });
vi.mock("@/lib/supabase", () => ({ supabaseConfigured: true, supabase: { rpc: (n: string, a: unknown) => rpc(n, a) } }));

import { I18nProvider } from "@/i18n";
import type { PickedMention } from "@/lib/mentions";
import type { BedOccupancy } from "@/lib/types";
import { MentionTextarea } from "./MentionTextarea";

const bed = (label: string, room: string, name?: string, kind = "room") => ({
  lodge_id: "a", room_id: `${kind}${room}`, room_kind: kind, room_code: room, bed_id: `b${label}`, bed_label: label, bed_status: "in_use",
  resident_id: name ? `r-${name}` : null, stay_id: name ? `s-${name}` : null, first_name: name ?? null, last_name: name ? "Demo" : null,
}) as unknown as BedOccupancy;
const BEDS = [bed("1A", "1", "Rowan"), bed("1B", "1"), bed("4A", "4", "Robin"), bed("10A", "10"), bed("Apt1A", "1", undefined, "apartment")];
const STAFF = [{ id: "s1", full_name: "Rosa", display_name: null, role: "porter" }];

let picked: PickedMention[] = [];
let setHouse: (id: string) => void = () => {};
function Host({ exclude }: { exclude?: string }) {
  const [value, setValue] = useState("");
  const [list, setList] = useState<PickedMention[]>([]);
  const [house, setH] = useState("a");
  picked = list;
  setHouse = setH;
  return <I18nProvider><MentionTextarea value={value} onChange={setValue} picked={list} onPicked={setList} lodgeId={house} beds={BEDS} staff={STAFF as never} label="Entry" excludeEntry={exclude} /></I18nProvider>;
}
const box = () => screen.getByLabelText("Entry") as HTMLTextAreaElement;
const type = (value: string) => fireEvent.change(box(), { target: { value } });
const options = () => screen.queryAllByRole("option").map((o) => o.textContent);

beforeEach(() => {
  reports = [
    { id: "e1", report_code: "AMS261228001", kind: "note", body: "Lamp broken in the corridor near the stairs", occurred_at: "2026-12-28T10:00:00Z", created_at: "2026-12-28T10:00:00Z" },
    { id: "e2", report_code: "AMS261227002", kind: "note", body: "Door sticks", occurred_at: "2026-12-27T10:00:00Z", created_at: "2026-12-27T10:00:00Z" },
  ];
  reportsError = null;
  byCode = null;
});
afterEach(() => { cleanup(); rpc.mockClear(); });

describe("MentionTextarea", () => {
  it("#1 lists beds and Room 1 of this house only", () => {
    render(<Host />);
    type("lamp in #1");
    expect(options()).toEqual(["#Room 12 beds", "#1ARowan Demo", "#1BFree bed", "#Room 101 bed", "#10AFree bed", "#Apt 11 bed"]);
  });
  it("#Room 4 and #Apt narrow the list", () => {
    render(<Host />);
    type("#Room 4");
    expect(options()).toEqual(["#Room 41 bed"]);
    type("#apt");
    expect(options()).toEqual(["#Apt 11 bed", "#Apt1AFree bed"]);
  });
  it("arrow down and Enter choose the second item; Esc closes and keeps the text", () => {
    render(<Host />);
    type("lamp in #1");
    expect(box().getAttribute("aria-expanded")).toBe("true");
    fireEvent.keyDown(box(), { key: "ArrowDown" });
    const active = document.getElementById(box().getAttribute("aria-activedescendant")!)!;
    expect(active.textContent).toContain("#1A");
    expect(active.getAttribute("aria-selected")).toBe("true");
    fireEvent.keyDown(box(), { key: "Enter" });
    expect(box().value).toBe("lamp in #1A ");
    expect(picked).toEqual([{ kind: "#", label: "1A", target: { bed_id: "b1A" } }]);
    expect(options()).toEqual([]);
    type("lamp in #1A and #4");
    expect(options()).not.toEqual([]);
    expect(fireEvent.keyDown(box(), { key: "Escape" })).toBe(false); // não fecha o diálogo em volta
    expect(options()).toEqual([]);
    expect(box().value).toBe("lamp in #1A and #4");
  });
  it("the cursor is right after the choice at once, so fast typing stays in order", () => {
    render(<Host />);
    const spy = vi.spyOn(box(), "setSelectionRange");
    type("see #1");
    fireEvent.keyDown(box(), { key: "Enter" });
    expect(spy).toHaveBeenCalledWith(12, 12); // no mesmo evento, sem esperar o próximo quadro
  });
  it("arrow up from the first item goes to the last", () => {
    render(<Host />);
    type("#Room 1");
    fireEvent.keyDown(box(), { key: "ArrowUp" });
    fireEvent.keyDown(box(), { key: "Tab" });
    expect(box().value).toBe("#Room 10 ");
  });
  it("Enter with the menu closed makes a new line", () => {
    render(<Host />);
    type("all quiet");
    expect(fireEvent.keyDown(box(), { key: "Enter" })).toBe(true);
    type("Careful !");
    expect(fireEvent.keyDown(box(), { key: "Enter" })).toBe(true);
    expect(fireEvent.keyDown(box(), { key: "Escape" })).toBe(true);
  });
  it("Enter that ends an accented letter does not choose", () => {
    render(<Host />);
    type("#1");
    fireEvent.keyDown(box(), { key: "Enter", isComposing: true });
    expect(box().value).toBe("#1");
  });
  it("@ lists people with the bed or the role", () => {
    render(<Host />);
    type("@Ro");
    expect(options()).toEqual(["@Rowan Demo1A", "@Robin Demo4A", "@Rosaporter"]);
  });
  it("!AMS26 lists recent reports with date and start of the text", async () => {
    render(<Host />);
    expect(rpc).not.toHaveBeenCalled();
    type("see !AMS26");
    expect(await screen.findAllByRole("option")).toHaveLength(2);
    expect(options()[0]).toBe("!AMS26122800128/12/2026 · Lamp broken in the corridor near the stairs");
    expect(rpc).toHaveBeenCalledWith("recent_reports", { p_lodge: "a" });
    fireEvent.click(screen.getAllByRole("option")[1]);
    expect(box().value).toBe("see !AMS261227002 ");
    expect(picked).toEqual([{ kind: "!", label: "AMS261227002", target: { ref_entry_id: "e2" } }]);
    type("see !AMS261227002 and !002");
    expect(options()).toHaveLength(1);
    expect(rpc).toHaveBeenCalledTimes(1);
  });
  it("the entry being edited is not offered", async () => {
    render(<Host exclude="e1" />);
    type("!ams");
    expect(await screen.findAllByRole("option")).toHaveLength(1);
  });
  it("a full older code is found by report_by_code; unknown says No report found", async () => {
    byCode = { entry_id: "old", report_code: "AMS261101004", operational_day: "2026-11-01", body: "Old one" };
    render(<Host />);
    type("!ams261101004");
    fireEvent.click(await screen.findByRole("option"));
    expect(box().value).toBe("!AMS261101004 ");
    expect(picked[0].target).toEqual({ ref_entry_id: "old" });
    byCode = null;
    type("!AMS261101005");
    expect(await screen.findByText("No report found")).toBeTruthy();
    expect(options()).toEqual([]);
    expect(fireEvent.keyDown(box(), { key: "Enter" })).toBe(true);
  });
  it("recent reports that fail are said so and asked again the next time", async () => {
    reportsError = { message: "offline" };
    render(<Host />);
    type("!A");
    expect(await screen.findByText("Reports did not load. The entry can still be saved.")).toBeTruthy();
    reportsError = null;
    type("!");
    type("!A");
    expect(await screen.findAllByRole("option")).toHaveLength(2);
  });
  it("changing the house removes chosen places and reports of the other house", async () => {
    render(<Host />);
    type("#1A");
    fireEvent.click(within(screen.getByRole("listbox")).getAllByRole("option")[0]);
    type("#1A @Ro");
    fireEvent.click(screen.getAllByRole("option")[0]);
    expect(picked).toHaveLength(2);
    setHouse("c");
    await waitFor(() => expect(picked.map((p) => p.kind)).toEqual(["@"]));
  });
  it("a click elsewhere in the text closes the menu", () => {
    render(<Host />);
    type("lamp in #1");
    box().setSelectionRange(2, 2);
    fireEvent.select(box());
    expect(options()).toEqual([]);
  });
});
