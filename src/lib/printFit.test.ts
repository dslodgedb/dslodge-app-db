import { describe, expect, it } from "vitest";
import { fitPage, PAGE_MM } from "./printFit";

describe("folha impressa em uma página A4 em pé", () => {
  it("reserva folga para o cabeçalho que o navegador acrescenta", () => expect(PAGE_MM).toBe(266));
  it.each([1, 27, 37, 44, 52, 60])("%i camas cabem em uma página", (rows) => {
    const f = fitPage(rows, 30, 5);
    expect(f.rowMm * (rows + f.blanks) + 30).toBeLessThanOrEqual(266);
    expect(f.rowMm).toBeGreaterThanOrEqual(3.9);
    expect(f.rowMm).toBeLessThanOrEqual(7);
    expect(f.fontPt).toBeGreaterThanOrEqual(7.5);
  });
  it("44 camas mantêm 5 linhas em branco e letra de 8,5 pt", () => expect(fitPage(44, 30, 5)).toMatchObject({ blanks: 5, fontPt: 8.5 }));
  it("sem espaço, corta as linhas em branco antes de apertar as camas", () => expect(fitPage(60, 30, 5).blanks).toBeLessThan(5));
  it("casa enorme continua em uma página, com letra menor", () => {
    const f = fitPage(80, 30, 5);
    expect(f.rowMm * 80 + 30).toBeLessThanOrEqual(266);
    expect(f.fontPt).toBeLessThan(7.5);
  });
});
