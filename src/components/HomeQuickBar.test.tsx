// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it } from "vitest";
import { I18nProvider } from "@/i18n";
import { QuickActions } from "./HomeQuickBar";

afterEach(cleanup);

describe("QuickActions", () => {
  it("atalhos: três sempre à vista e o resto em More no celular", () => {
    const { container } = render(<I18nProvider><MemoryRouter><QuickActions /></MemoryRouter></I18nProvider>);
    expect(screen.getAllByRole("link").map((l) => [l.textContent, l.getAttribute("href")])).toEqual([
      ["New Handover", "/handover?new=1"], ["Check-In List", "/sheet"], ["Seen", "/sheet?view=seen"], ["Residents", "/residents"], ["Bed map", "/beds"], ["Maintenance", "/maintenance"]]);
    expect(container.querySelectorAll(".pill-action.is-extra")).toHaveLength(3);
    const more = screen.getByRole("button", { name: "More" });
    fireEvent.click(more);
    expect(more.getAttribute("aria-expanded")).toBe("true");
    expect(container.querySelector(".quickbar-actions.is-open")).toBeTruthy();
  });
});
