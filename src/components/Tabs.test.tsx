// @vitest-environment jsdom
import { describe, it, expect, afterEach } from "vitest";
import { cleanup, render, screen, fireEvent } from "@testing-library/react";
import { Tabs } from "./Tabs";

const items = [
  { value: "a", label: "Alpha" },
  { value: "b", label: "Beta" },
  { value: "c", label: "Gamma" },
];

function size(scrollWidth: number, clientWidth: number) {
  Object.defineProperty(HTMLElement.prototype, "scrollWidth", { configurable: true, get: () => scrollWidth });
  Object.defineProperty(HTMLElement.prototype, "clientWidth", { configurable: true, get: () => clientWidth });
}

afterEach(() => {
  cleanup();
  delete (HTMLElement.prototype as unknown as Record<string, unknown>).scrollWidth;
  delete (HTMLElement.prototype as unknown as Record<string, unknown>).clientWidth;
});

describe("Tabs scroll hint", () => {
  it("has no hint when every tab fits", () => {
    size(300, 300);
    render(<Tabs items={items} value="a" onChange={() => {}} label="T" />);
    expect(screen.getByRole("tablist").getAttribute("data-more")).toBeNull();
  });

  it("hints more tabs at the end when the strip overflows", () => {
    size(600, 300);
    render(<Tabs items={items} value="a" onChange={() => {}} label="T" />);
    expect(screen.getByRole("tablist").getAttribute("data-more")).toBe("end");
  });

  it("updates the hint after scrolling", () => {
    size(600, 300);
    render(<Tabs items={items} value="a" onChange={() => {}} label="T" />);
    const list = screen.getByRole("tablist");
    list.scrollLeft = 150;
    fireEvent.scroll(list);
    expect(list.getAttribute("data-more")).toBe("both");
    list.scrollLeft = 300;
    fireEvent.scroll(list);
    expect(list.getAttribute("data-more")).toBe("start");
  });
});
