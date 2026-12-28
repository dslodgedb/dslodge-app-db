// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import { I18nProvider } from "@/i18n";
import { HomeQuickBar, QuickActions, greetingKey } from "./HomeQuickBar";

afterEach(cleanup);

describe("greetingKey", () => {
  it("manhã, tarde e noite", () => {
    expect(greetingKey(6)).toBe("today.greetMorning");
    expect(greetingKey(12)).toBe("today.greetAfternoon");
    expect(greetingKey(17)).toBe("today.greetAfternoon");
    expect(greetingKey(18)).toBe("today.greetEvening");
    expect(greetingKey(0)).toBe("today.greetMorning");
  });
});

describe("HomeQuickBar", () => {
  const show = () => render(<I18nProvider><MemoryRouter><HomeQuickBar name="Seán Murphy" hour={15} /></MemoryRouter></I18nProvider>);
  it("saúda pelo primeiro nome", () => {
    show();
    expect(screen.getByRole("heading", { name: "Good afternoon, Seán" })).toBeTruthy();
  });
  it("atalhos: três sempre à vista e o resto em More no celular", () => {
    const { container } = render(<I18nProvider><MemoryRouter><QuickActions /></MemoryRouter></I18nProvider>);
    expect(screen.getAllByRole("link").map((l) => [l.textContent, l.getAttribute("href")])).toEqual([
      ["New Handover", "/handover"], ["Check-In List", "/sheet"], ["Seen", "/sheet?view=seen"], ["Residents", "/residents"], ["Bed map", "/beds"], ["Maintenance", "/maintenance"]]);
    expect(container.querySelectorAll(".pill-action.is-extra")).toHaveLength(3);
    const more = screen.getByRole("button", { name: "More" });
    fireEvent.click(more);
    expect(more.getAttribute("aria-expanded")).toBe("true");
    expect(container.querySelector(".quickbar-actions.is-open")).toBeTruthy();
  });
  it("a busca avisa o Layout para abrir a busca de telas", () => {
    const spy = vi.fn();
    window.addEventListener("ds:palette", spy);
    show();
    fireEvent.click(screen.getByRole("button", { name: /Search screens/ }));
    expect(spy).toHaveBeenCalled();
    window.removeEventListener("ds:palette", spy);
  });
});
