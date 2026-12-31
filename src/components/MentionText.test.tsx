// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, expect, it } from "vitest";
import { I18nProvider } from "@/i18n";
import type { MentionRow } from "@/lib/mentions";
import { MentionText } from "./MentionText";

afterEach(cleanup);
const M: MentionRow = { resident_id: null, staff_id: null, room_id: null, bed_id: null, ref_entry_id: null, label: null };
const names: Record<string, string> = { r1: "Rowan Ellis", s1: "Rosa" };
const show = (body: string, mentions: MentionRow[], voided = false) => render(<I18nProvider><MemoryRouter><MentionText body={body} mentions={mentions} nameOf={(id) => names[id] ?? "…"} voided={voided} /></MemoryRouter></I18nProvider>);

it("the three kinds are highlighted and open person, bed map and report", () => {
  const { container } = show("@Rowan Ellis in #Room 2 (#2A) asked about !AMS261228002, told @Rosa", [{ ...M, resident_id: "r1" }, { ...M, room_id: "rm2", label: "Room 2" }, { ...M, bed_id: "b2", label: "2A" }, { ...M, ref_entry_id: "e2", label: "AMS261228002" }, { ...M, staff_id: "s1" }]);
  expect(container.querySelector("p")!.textContent).toBe("@Rowan Ellis in #Room 2 (#2A) asked about !AMS261228002, told @Rosa");
  expect(screen.getAllByRole("link").map((l) => [l.textContent, l.getAttribute("href")])).toEqual([["@Rowan Ellis", "/residents/r1"], ["#Room 2", "/beds?room=rm2"], ["#2A", "/beds?bed=b2"], ["!AMS261228002", "/handover?code=AMS261228002"]]);
  expect(container.querySelectorAll(".mention-hl")).toHaveLength(5);
  expect(container.querySelector(".mention-chips")).toBeNull();
});
it("a linked person no longer named in the text still shows as a chip", () => {
  const { container } = show("Warning: Rowan Ellis. Noise", [{ ...M, resident_id: "r1" }]);
  expect(container.querySelectorAll(".mention-hl")).toHaveLength(0);
  expect(screen.getByRole("link", { name: "@Rowan Ellis" }).className).toContain("chip");
});
it("a voided entry has no active highlight", () => {
  const { container } = show("@Rowan Ellis left", [{ ...M, resident_id: "r1" }], true);
  expect(container.querySelector(".mention-hl")).toBeNull();
  expect(container.querySelector("p")!.textContent).toBe("@Rowan Ellis left");
});
it("text is never read as HTML", () => {
  const { container } = show("<img src=x> @Rosa", [{ ...M, staff_id: "s1" }]);
  expect(container.querySelector("img")).toBeNull();
});
