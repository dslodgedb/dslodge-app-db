// O estado da lista fica só na memória e só para a mesma conta (a busca pode ter nome ou PASS ID).
import { expect, it } from "vitest";
import { saveResidentsView, takeResidentsView, type ResidentsView } from "./residentsView";

const view: ResidentsView = { tab: "former", house: "a", lodge: "a", term: "Morgan", room: "", warnings: "", sort: { key: "exit", dir: "desc" }, scroll: 420, focusId: "m1" };
it("devolve o estado uma vez, para a mesma conta", () => {
  saveResidentsView("staff-1", view);
  expect(takeResidentsView("staff-1")).toEqual(view);
  expect(takeResidentsView("staff-1")).toBeNull();
});
it("outra conta no mesmo computador não recebe a busca, e ela é apagada", () => {
  saveResidentsView("staff-1", view);
  expect(takeResidentsView("staff-2")).toBeNull();
  expect(takeResidentsView("staff-1")).toBeNull();
});
it("nada vai para o armazenamento do navegador", () => {
  saveResidentsView("staff-1", view);
  expect(JSON.stringify({ ...(globalThis.localStorage ?? {}), ...(globalThis.sessionStorage ?? {}) })).not.toContain("Morgan");
});
