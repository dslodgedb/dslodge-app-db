// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { AttentionItem } from "@/lib/useAttention";

vi.mock("@/lib/supabase", () => ({ supabase: {} }));
vi.mock("@/auth/AuthProvider", () => ({ useAuth: () => ({ lodges: [{ id: "a", code: "AMIENS", name: "Amiens St.", short_name: "Amiens" }, { id: "c", code: "CONNOLLY", name: "Connolly", short_name: "Connolly" }] }) }));
import { I18nProvider } from "@/i18n";
import { AttentionTable } from "./AttentionTable";

afterEach(cleanup);
const item = (key: string, o: Partial<AttentionItem> = {}): AttentionItem => ({ key, lodgeId: "a", text: `Issue ${key}`, to: "/maintenance", code: null, urgent: false, due: null, ...o });
const show = (items: AttentionItem[], failed: string[] = []) => render(<I18nProvider><MemoryRouter><AttentionTable items={items} failed={failed} /></MemoryRouter></I18nProvider>);
const rows = () => screen.getAllByRole("row").slice(1);

describe("AttentionTable", () => {
  it("lists house, issue, due and a Review link; urgent rows come first", () => {
    show([item("late", { lodgeId: "c", text: "2 Welfare Checks overdue", to: "/handover", urgent: true, due: "overdue" }), item("m")]);
    expect(screen.getAllByRole("columnheader").map((h) => h.textContent)).toEqual(["House", "Issue", "Due", "Action"]);
    expect(within(rows()[0]).getAllByRole("cell").map((c) => c.textContent)).toEqual(["Connolly", "2 Welfare Checks overdue", "Overdue", "Review"]);
    const link = within(rows()[0]).getByRole("link", { name: "Review: Connolly, 2 Welfare Checks overdue" });
    expect(link.getAttribute("href")).toBe("/handover");
  });
  it("due shows Overdue or Now for urgent items and a dash when there is no deadline", () => {
    show([item("1", { urgent: true, due: "overdue" }), item("2", { urgent: true, due: "now" }), item("3")]);
    expect(rows().map((r) => within(r).getAllByRole("cell")[2].textContent)).toEqual(["Overdue", "Now", "—No deadline"]);
  });
  it("the report code opens the report", () => {
    show([item("w", { urgent: true, due: "now", code: "AMS261228001" })]);
    expect(screen.getByRole("link", { name: "Report AMS261228001" })).toBeTruthy();
  });
  it("one house failing says so; it never says that nothing needs attention", () => {
    show([], ["c"]);
    expect(screen.getByRole("status").textContent).toContain("Connolly could not be checked");
    expect(screen.queryByText("Nothing needs attention right now")).toBeNull();
  });
  it("nothing needed: Nothing needs attention right now", () => {
    show([]);
    expect(screen.getByText("Nothing needs attention right now")).toBeTruthy();
    expect(screen.queryByRole("table")).toBeNull();
  });
  it("every urgent row is in view; the rest goes behind Show all", () => {
    show([...Array.from({ length: 6 }, (_, i) => item(`u${i}`, { urgent: true, due: "overdue" })), item("m1"), item("m2")]);
    expect(rows()).toHaveLength(6);
    fireEvent.click(screen.getByRole("button", { name: "Show all (8)" }));
    expect(rows()).toHaveLength(8);
  });
});
