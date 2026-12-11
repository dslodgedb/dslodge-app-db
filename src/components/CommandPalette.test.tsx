// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeAll } from "vitest";
import { MemoryRouter } from "react-router-dom";
import { House, Users } from "lucide-react";
import { I18nProvider } from "@/i18n";
import { CommandPalette, filterItems } from "./CommandPalette";
import { UserMenu } from "./UserMenu";

describe("filterItems", () => {
  const items = [{ text: "Residents" }, { text: "Handover" }, { text: "Mainténance" }];
  it("ignora maiúsculas e acentos", () => {
    expect(filterItems(items, "MAINTEN").map((i) => i.text)).toEqual(["Mainténance"]);
    expect(filterItems(items, "  ").length).toBe(3);
    expect(filterItems(items, "zzz")).toEqual([]);
  });
});

describe("CommandPalette", () => {
  it("filtra e fecha ao escolher", () => {
    const onClose = vi.fn();
    render(<MemoryRouter><I18nProvider><CommandPalette onClose={onClose} items={[{ to: "/", label: "nav.today", icon: House }, { to: "/residents", label: "nav.residents", icon: Users }]} /></I18nProvider></MemoryRouter>);
    fireEvent.change(screen.getByRole("combobox"), { target: { value: "resid" } });
    expect(screen.getAllByRole("option")).toHaveLength(1);
    fireEvent.keyDown(screen.getByRole("combobox"), { key: "Enter" });
    expect(screen.queryByText("No screen found")).toBeNull();
  });
});

describe("UserMenu", () => {
  it("abre com nome e função, e chama Sign out", () => {
    const out = vi.fn();
    render(<I18nProvider><UserMenu name="Ana Silva" role="Admin" onSignOut={out} /></I18nProvider>);
    expect(screen.queryByRole("menu")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Account menu" }));
    expect(screen.getByText("Ana Silva")).toBeTruthy();
    fireEvent.click(screen.getByRole("menuitem", { name: /Sign out/ }));
    expect(out).toHaveBeenCalled();
  });
});
afterEach(cleanup);
beforeAll(() => {
  HTMLDialogElement.prototype.showModal = function () { this.setAttribute("open", ""); };
  HTMLDialogElement.prototype.close = function () { this.removeAttribute("open"); };
});
