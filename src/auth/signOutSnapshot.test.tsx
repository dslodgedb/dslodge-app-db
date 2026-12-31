// @vitest-environment jsdom
// Sign out da gestão apaga os dados de moradores deste navegador; a conta da casa mantém a folha de incêndio.
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
let role = "manager";
vi.mock("@/lib/supabase", () => ({ supabaseConfigured: true, supabase: {
  auth: { getSession: async () => ({ data: { session: { user: { id: "u" } } } }), onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }), signOut: async () => ({}) },
  rpc: async (n: string) => ({ data: n === "mfa_satisfied" ? true : null }),
  from: (n: string) => n === "staff"
    ? { select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { id: "s", role } }) }) }) }
    : { select: () => ({ eq: () => ({ order: async () => ({ data: [] }) }) }) },
} }));
import { I18nProvider } from "@/i18n";
import { AuthProvider, useAuth } from "./AuthProvider";
const Out = () => { const { stage, signOut } = useAuth(); return stage === "ready" ? <button onClick={() => void signOut()}>out</button> : null; };
afterEach(cleanup);
it.each([["manager", null], ["station", "x"]])("%s", async (r, left) => {
  role = r;
  localStorage.setItem("continuity.snapshot.s", "x");
  localStorage.setItem("ui.theme", "dark");
  sessionStorage.setItem("handover.draft.s.a", "x");
  render(<I18nProvider><AuthProvider><Out /></AuthProvider></I18nProvider>);
  const b = await waitFor(() => screen.getByText("out"));
  await act(async () => b.click());
  expect(localStorage.getItem("continuity.snapshot.s")).toBe(left);
  expect(sessionStorage.getItem("handover.draft.s.a")).toBeNull();
  expect(localStorage.getItem("ui.theme")).toBe("dark");
});
