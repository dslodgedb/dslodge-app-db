// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it } from "vitest";
import { I18nProvider } from "@/i18n";
import type { MentionRow } from "@/lib/mentions";
import { MentionChips } from "./MentionChips";

afterEach(cleanup);
const M: MentionRow = { resident_id: null, staff_id: null, room_id: null, bed_id: null, ref_entry_id: null, label: null };
const show = (mentions: MentionRow[]) => render(<I18nProvider><MemoryRouter><MentionChips mentions={mentions} nameOf={(id) => `Name ${id}`} /></MemoryRouter></I18nProvider>);

describe("MentionChips", () => {
  it("each type has its symbol, link and a name for screen readers", () => {
    show([{ ...M, resident_id: "r1" }, { ...M, staff_id: "s1" }, { ...M, room_id: "q1", label: "Room 4" }, { ...M, bed_id: "b1", label: "1A" }, { ...M, ref_entry_id: "e1", label: "AMS261228002" }]);
    const link = (name: string) => { const a = screen.getByRole("link", { name }); return [a.textContent, a.getAttribute("href")]; };
    expect(link("@Name r1")).toEqual(["@Name r1", "/residents/r1"]);
    expect(link("Room 4")).toEqual(["#Room 4", "/beds?room=q1"]);
    expect(link("Bed 1A")).toEqual(["#1A", "/beds?bed=b1"]);
    expect(link("Report AMS261228002")).toEqual(["!AMS261228002", "/handover?code=AMS261228002"]);
    expect(screen.getByText("@Name s1").tagName).toBe("SPAN");
  });
  it("no mentions, no empty line", () => expect(show([]).container.innerHTML).toBe(""));
});
