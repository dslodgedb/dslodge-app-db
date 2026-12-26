// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { I18nProvider } from "@/i18n";
import { ToastProvider } from "@/components/Toast";
import { Hours } from "./Hours";

const ROWS = [
  { staff_id: "1", full_name: "Test A", role: "cleaner", planned_minutes: 47 * 60, effective_minutes: 73 * 60 },
  { staff_id: "2", full_name: "Test B", role: "staff", planned_minutes: 36 * 60 + 45, effective_minutes: 72 * 60 + 30 },
];
vi.mock("@/auth/AuthProvider", () => ({ useAuth: () => ({ lodges: [] }) }));
vi.mock("@/lib/supabase", () => ({ supabaseConfigured: true, supabase: { rpc: (n: string) => Promise.resolve({ data: n === "staff_hours" ? ROWS : [], error: null }) } }));
afterEach(cleanup);

it("mostra o total na tela e no CSV, com subtotal por perfil", async () => {
  let csv: Blob | undefined;
  URL.createObjectURL = (b) => { csv = b as Blob; return "blob:x"; };
  URL.revokeObjectURL = () => undefined;
  HTMLAnchorElement.prototype.click = () => undefined;
  render(<MemoryRouter><I18nProvider><ToastProvider><Hours /></ToastProvider></I18nProvider></MemoryRouter>);
  const row = (await screen.findByText("Total")).closest("tr")!;
  expect(within(row).getByText("83 h 45")).toBeTruthy();
  expect(within(row).getByText("145 h 30")).toBeTruthy();
  expect(within(row).getByText("+61 h 45")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: /export/i }));
  const text = await new Promise<string>((ok) => { const f = new FileReader(); f.onload = () => ok(String(f.result)); f.readAsText(csv!); });
  expect(text).toContain("TOTAL,2 people,83:45,145:30,61:45");
  expect(text).toMatch(/Total by profile,People,Planned,Worked,Difference\r\nCleaner,1,47:00,73:00,26:00\r\n/);
});
