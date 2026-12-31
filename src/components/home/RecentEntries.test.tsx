// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

let rows: unknown[] = [], error: unknown = null, asked: unknown[][] = [];
vi.mock("@/lib/supabase", () => ({ supabase: { from: () => {
  const q: Record<string, unknown> = { then: (ok: (v: unknown) => void) => ok({ data: error ? null : rows, error }) };
  for (const m of ["select", "eq", "order", "limit"]) q[m] = (...a: unknown[]) => { asked.push([m, ...a]); return q; };
  return q;
} } }));
import { I18nProvider } from "@/i18n";
import { RecentEntries } from "./RecentEntries";

beforeEach(() => { rows = []; error = null; asked = []; });
afterEach(cleanup);
const show = () => render(<I18nProvider><MemoryRouter><RecentEntries lodgeId="a" /></MemoryRouter></I18nProvider>);

it("shows time, code and text of the last five active entries and links to each one", async () => {
  rows = [{ id: "1", report_code: "AMS261228001", body: "Reading lamp replaced in Room 2", occurred_at: "2026-12-28T01:05:00Z" }, { id: "2", report_code: null, body: "Welfare Check Done", occurred_at: "2026-12-28T00:00:00Z" }];
  show();
  const first = await screen.findByRole("link", { name: /01:05.*AMS261228001.*Reading lamp replaced in Room 2/ });
  expect(first.getAttribute("href")).toBe("/handover?code=AMS261228001");
  expect(screen.getByRole("link", { name: /00:00.*Welfare Check Done/ }).getAttribute("href")).toBe("/handover");
  expect(asked).toContainEqual(["eq", "lodge_id", "a"]);
  expect(asked).toContainEqual(["eq", "status", "active"]);
  expect(asked).toContainEqual(["limit", 5]);
  expect(screen.getByRole("link", { name: "View handover" }).getAttribute("href")).toBe("/handover");
});
it("says when it could not load, never that there is nothing", async () => {
  error = { message: "network" };
  show();
  expect(await screen.findByText(/latest entries could not be loaded/)).toBeTruthy();
  expect(screen.queryByText(/No entries/)).toBeNull();
});
it("no entries yet", async () => {
  show();
  expect(await screen.findByText("No entries yet")).toBeTruthy();
});
