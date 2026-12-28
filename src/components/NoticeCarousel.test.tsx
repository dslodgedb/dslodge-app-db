// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { I18nProvider } from "@/i18n";
import { NoticeCarousel } from "./NoticeCarousel";

class PE extends MouseEvent { pointerType: string; constructor(t: string, o: PointerEventInit = {}) { super(t, o); this.pointerType = o.pointerType ?? "touch"; } }
vi.stubGlobal("PointerEvent", PE); (window as unknown as { PointerEvent: unknown }).PointerEvent = PE;

afterEach(() => { cleanup(); vi.useRealTimers(); });
const list = (...ids: string[]) => ids.map((id) => ({ id }));
const ui = (ids: string[]) => <I18nProvider><NoticeCarousel items={list(...ids)} label="Notice Board" render={(n) => <p data-testid="shown">{n.id}</p>} /></I18nProvider>;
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
  it("um aviso só: sem setas e sem pontos", () => {
    render(ui(["n1"]));
    expect(screen.queryAllByRole("button")).toHaveLength(0);
    expect(screen.queryByText("1 of 1")).toBeNull();
  });
  it("chega um aviso novo: o texto que está sendo lido fica, o contador vira 2 of 4", () => {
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
  it("as setas do teclado funcionam no quadro e um ponto leva ao aviso", () => {
    render(ui(["n1", "n2", "n3"]));
    fireEvent.keyDown(screen.getByRole("group", { name: "Notice Board" }), { key: "ArrowRight" });
    expect(shown()).toBe("n2");
    fireEvent.keyDown(screen.getByRole("group", { name: "Notice Board" }), { key: "ArrowLeft" });
    expect(shown()).toBe("n1");
    fireEvent.click(screen.getByRole("button", { name: "Notice 3 of 3" }));
    expect(shown()).toBe("n3");
  });
  it("arrastar mais de 40 px para o lado troca; para cima ou para baixo não; selecionar texto com o mouse não", () => {
    render(ui(["n1", "n2", "n3"]));
    swipe(-30, 0); expect(shown()).toBe("n1");
    swipe(-60, 200); expect(shown()).toBe("n1");
    swipe(-90, 0, "mouse"); expect(shown()).toBe("n1");
    swipe(-60, 5); expect(shown()).toBe("n2");
    swipe(60, 5); expect(shown()).toBe("n1");
  });
  it("nada muda sozinho em 10 minutos", () => {
    vi.useFakeTimers();
    render(ui(["n1", "n2"]));
    vi.advanceTimersByTime(600_000);
    expect(shown()).toBe("n1");
  });
  it("com mais de 10 avisos fica só o contador", () => {
    render(ui(Array.from({ length: 11 }, (_, i) => `n${i}`)));
    expect(screen.getByText("1 of 11")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Notice 3 of 11" })).toBeNull();
  });
});
