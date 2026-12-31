// @vitest-environment jsdom
// Revisão 8: um seletor de casa no topo — só Admin escolhe; conta de casa (station) fica presa à sua casa.
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

let role: "manager" | "station" | "porter" = "manager";
const LODGES = [
  { id: "a", code: "AMIENS", name: "Amiens St.", short_name: "Amiens", has_dinner: true, has_laundry: false },
  { id: "c", code: "CONNOLLY", name: "Connolly", short_name: "Connolly", has_dinner: false, has_laundry: true },
];
vi.mock("@/lib/supabase", () => ({ supabaseConfigured: true, supabase: { rpc: async () => ({ data: null, error: null }), from: () => ({}) } }));
vi.mock("@/auth/AuthProvider", () => ({
  useAuth: () => ({
    lodges: role === "station" ? [LODGES[0]] : LODGES,
    post: null,
    staff: { id: "me", full_name: "Me", display_name: null, role, home_lodge_id: "a" },
    isManagement: role === "manager",
  }),
}));

import { I18nProvider } from "@/i18n";
import { ActiveLodgeProvider, useActiveLodge } from "@/lib/activeLodge";
import { LodgeTabs } from "./LodgeTabs";
import { ScopeSelect } from "./ScopeSelect";

const Probe = () => { const { activeId, scope, setActiveId } = useActiveLodge(); return <><output data-testid="at">{`${useLocation().pathname} ${activeId} ${scope}`}</output><LodgeTabs value={activeId} onChange={setActiveId} /></>; };
const show = (path = "/") => render(<I18nProvider><MemoryRouter initialEntries={[path]}><ActiveLodgeProvider><ScopeSelect /><Probe /></ActiveLodgeProvider></MemoryRouter></I18nProvider>);
const button = () => screen.getByRole("button", { name: /Active house/ });
const at = () => screen.getByTestId("at").textContent;
const pick = (name: string) => { fireEvent.click(button()); fireEvent.click(screen.getByRole("option", { name })); };

beforeEach(() => { role = "manager"; window.localStorage.clear(); delete document.documentElement.dataset.house; });
afterEach(cleanup);

describe("seletor de casa no topo", () => {
  it("on Home, Management shows both houses and Amiens opens the house preview", () => {
    show();
    expect(button().textContent).toBe("Management");
    fireEvent.click(button());
    expect(screen.getAllByRole("option").map((o) => o.textContent)).toEqual(["Management", "Amiens St.", "Connolly"]);
    expect(screen.getByRole("option", { selected: true }).textContent).toBe("Management");
    fireEvent.click(screen.getByRole("option", { name: "Connolly" }));
    expect(at()).toBe("/ c c");
    expect(button().textContent).toBe("Connolly");
    expect(document.documentElement.dataset.house).toBe("connolly");
  });
  it("on another page the selector shows the active house; Management goes to Home", () => {
    show("/handover");
    expect(button().textContent).toBe("Amiens St.");
    pick("Connolly");
    expect(at()).toBe("/handover c all"); // trocar a casa numa tela não muda a Home da gestão
    expect(button().textContent).toBe("Connolly");
    pick("Management");
    expect(at()).toBe("/ c all");
  });
  it("a house account sees a fixed name and no control, even with another house saved in the browser", () => {
    role = "station";
    window.localStorage.setItem("lodge.active", "c");
    const { container } = show();
    expect(screen.queryByRole("button")).toBeNull();
    expect(container.querySelector(".house-chip")!.textContent).toBe("Amiens St.");
    expect(document.documentElement.dataset.house).toBe("amiens");
  });
  it("management pages show the house name instead of a second selector", () => {
    show("/handover");
    expect(screen.queryAllByRole("tab")).toHaveLength(0);
    expect(document.querySelector(".chip")!.textContent).toBe("Amiens St.");
  });
  it("staff who cover both houses keep the tabs on the page", () => {
    role = "porter";
    show("/handover");
    expect(screen.queryByRole("button", { name: /Active house/ })).toBeNull();
    fireEvent.click(screen.getByRole("tab", { name: "Connolly" }));
    expect(at()).toBe("/handover c all");
  });
  it("arrow keys, Enter and Esc work and focus returns to the button", () => {
    show();
    const key = (k: string) => fireEvent.keyDown(document.activeElement!, { key: k });
    fireEvent.click(button());
    expect(document.activeElement!.textContent).toBe("Management");
    key("ArrowDown"); key("ArrowDown"); key("ArrowDown"); key("ArrowUp");
    expect(document.activeElement!.textContent).toBe("Connolly");
    key("Escape");
    expect(screen.queryByRole("listbox")).toBeNull();
    expect(document.activeElement).toBe(button());
    expect(at()).toBe("/ a all");
    fireEvent.click(button()); key("End"); key("Enter");
    expect(at()).toBe("/ c c");
    expect(document.activeElement).toBe(button());
  });
});
