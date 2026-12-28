// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { StepRuler, type Step } from "./StepRuler";

afterEach(cleanup);
const steps: Step[] = [
  { key: "20:00", label: "20:00", state: "done", stateLabel: "done" },
  { key: "22:00", label: "22:00", state: "late", stateLabel: "late" },
  { key: "00:00", label: "00:00", state: "next", stateLabel: "Next" },
];

describe("StepRuler", () => {
  it("sem escolha é uma lista ordenada, com o passo atual marcado", () => {
    render(<StepRuler label="Welfare checks" steps={steps} />);
    const items = screen.getByRole("list", { name: "Welfare checks" }).querySelectorAll("li");
    expect([...items].map((li) => li.getAttribute("aria-current"))).toEqual([null, null, "step"]);
    expect(items[1].textContent).toContain("late");
  });
  it("com escolha, a seta passa ao próximo; o nome inclui o estado; um só ponto de parada no Tab", () => {
    const onChange = vi.fn();
    render(<StepRuler label="Slot" steps={steps} value="20:00" onChange={onChange} />);
    const tabs = screen.getAllByRole("tab");
    expect(tabs.map((x) => x.tabIndex)).toEqual([0, -1, -1]);
    expect(screen.getByRole("tab", { name: /22:00.*late/ })).toBeTruthy();
    fireEvent.keyDown(tabs[0], { key: "ArrowRight" });
    expect(onChange).toHaveBeenCalledWith("22:00");
    expect(document.activeElement).toBe(tabs[1]);
    fireEvent.keyDown(tabs[0], { key: "ArrowLeft" });
    expect(onChange).toHaveBeenLastCalledWith("00:00");
  });
});
