// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { I18nProvider } from "@/i18n";
import { NoticeCarousel } from "./NoticeCarousel";

class PE extends MouseEvent { pointerType: string; constructor(t: string, o: PointerEventInit = {}) { super(t, o); this.pointerType = o.pointerType ?? "touch"; } }
vi.stubGlobal("PointerEvent", PE); (window as unknown as { PointerEvent: unknown }).PointerEvent = PE;

afterEach(() => { cleanup(); vi.useRealTimers(); });
const list = (...ids: string[]) => ids.map((id) => ({ id }));
const ui = (ids: string[]) => <I18nProvider><NoticeCarousel items={list(...ids)} label="Notice Board" header={(nav) => <header>Notice Board {nav}</header>} render={(n) => <p data-testid="shown">{n.id}</p>} /></I18nProvider>;
const shown = () => screen.getByTestId("shown").textContent;
const next = () => fireEvent.click(screen.getByRole("button", { name: "Next notice" }));
const swipe = (dx: number, dy: number, pointerType = "touch") => {
  const el = screen.getByTestId("shown");
  fireEvent.pointerDown(el, { clientX: 200, clientY: 200, pointerType });
  fireEvent.pointerUp(el, { clientX: 200 + dx, clientY: 200 + dy, pointerType });
};

describe("NoticeCarousel", () => {
  it("mostra um aviso e 1 of 3; Next mostra o segundo; no fim dá a volta", () => {
    render(ui(["n1", "n2", "n3"]));
    expect(shown()).toBe("n1");
    expect(screen.getByText("1 of 3")).toBeTruthy();
    next();
    expect(shown()).toBe("n2");
    next(); next();
    expect(shown()).toBe("n1");
    fireEvent.click(screen.getByRole("button", { name: "Previous notice" }));
    expect(shown()).toBe("n3");
  });
  it("one notice: no arrows and no counter", () => {
    render(ui(["n1"]));
    expect(screen.queryAllByRole("button")).toHaveLength(0);
    expect(screen.queryByText("1 of 1")).toBeNull();
  });
  it("a new notice arriving keeps the one being read and updates the counter", () => {
    const { rerender } = render(ui(["n1", "n2", "n3"]));
    rerender(ui(["n0", "n1", "n2", "n3"]));
    expect(shown()).toBe("n1");
    expect(screen.getByText("2 of 4")).toBeTruthy();
  });
  it("o aviso lido é retirado: mostra o vizinho, mesmo com um novo chegando junto", () => {
    const { rerender } = render(ui(["n1", "n2", "n3"]));
    next();
    rerender(ui(["n0", "n1", "n3"]));
    expect(shown()).toBe("n3");
    rerender(ui(["n0", "n1"]));
    expect(shown()).toBe("n1");
  });
  it("as setas do teclado funcionam no quadro", () => {
    render(ui(["n1", "n2", "n3"]));
    fireEvent.keyDown(screen.getByRole("group", { name: "Notice Board" }), { key: "ArrowRight" });
    expect(shown()).toBe("n2");
    fireEvent.keyDown(screen.getByRole("group", { name: "Notice Board" }), { key: "ArrowLeft" });
    expect(shown()).toBe("n1");
  });
  it("arrows and counter live in the header, without dots", () => {
    render(ui(["n1", "n2", "n3"]));
    const header = document.querySelector("header")!;
    expect([...header.querySelectorAll("button")].map((b) => b.getAttribute("aria-label"))).toEqual(["Previous notice", "Next notice"]);
    expect(header.textContent).toBe("Notice Board 1 of 3");
    expect(screen.getAllByRole("button")).toHaveLength(2);
  });
  it("arrastar mais de 40 px para o lado troca; para cima ou para baixo não; selecionar texto com o mouse não", () => {
    render(ui(["n1", "n2", "n3"]));
    swipe(-30, 0); expect(shown()).toBe("n1");
    swipe(-60, 200); expect(shown()).toBe("n1");
    swipe(-90, 0, "mouse"); expect(shown()).toBe("n1");
    swipe(-60, 5); expect(shown()).toBe("n2");
    swipe(60, 5); expect(shown()).toBe("n1");
  });
  it("never moves by itself", () => {
    vi.useFakeTimers();
    render(ui(["n1", "n2"]));
    vi.advanceTimersByTime(600_000);
    expect(shown()).toBe("n1");
  });
});
