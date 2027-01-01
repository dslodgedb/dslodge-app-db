import { describe, expect, it } from "vitest";
import { parsePassScreen, type OcrWord } from "./passScreen";

// Pessoa fictícia. Posições medidas na tela "Booking Details" do PASS (1192 px de largura).
type Screen = { first?: string; last?: string; pass?: string; dob?: string; ppsn?: string };
const words = (text: string, x: number, y: number): OcrWord[] => {
  let at = x;
  return text.split(" ").map((w) => { const x0 = at; at += w.length * 8 + 5; return { text: w, confidence: 90, x0, y0: y, x1: at - 5, y1: y + 14 }; });
};
function screen({ first = "Rowan", last = "Ellis", pass = "900123", dob = "08/05/1986", ppsn = "0000000X" }: Screen = {}, columns = [30, 419, 808]): OcrWord[] {
  const [a, b, c] = columns;
  const pairs: [string, string, number, number][] = [
    ["Booking Dates:", "30/12/2026", a, 130], ["# of Adults:", "1", b, 130],
    ["First Name:", first, a, 376], ["PPSN:", ppsn, b, 376], ["Household ID:", "-", c, 376],
    ["Last Name:", last, a, 440], ["Gender:", "Male", b, 440],
    ["PASS ID:", pass, a, 504], ["Date of Birth:", dob, b, 504],
  ];
  return pairs.flatMap(([label, value, x, y]) => [...words(label, x, y), ...words(value, x, y + 24)]);
}
/** A mesma tela numa janela estreita: um campo por linha. */
const narrow = () => ["First Name:|Rowan", "PPSN:|0000000X", "Last Name:|Ellis", "Gender:|Male", "PASS ID:|900123", "Date of Birth:|08/05/1986"]
  .flatMap((p, i) => { const [l, v] = p.split("|"); return [...words(l, 20, 100 + i * 64), ...words(v, 20, 124 + i * 64)]; });
const without = (list: OcrWord[], ...labels: string[]) => list.filter((w) => !labels.includes(w.text));

const TODAY = "2027-01-02";
const ROWAN = { firstName: "Rowan", lastName: "Ellis", passId: "900123", dateOfBirth: "1986-05-08" };

describe("parsePassScreen", () => {
  it("lê os quatro campos e nunca o PPSN", () => {
    const r = parsePassScreen(screen(), TODAY);
    expect(r).toEqual(ROWAN);
    expect(JSON.stringify(r)).not.toContain("0000000X");
  });
  it("nome composto sai inteiro", () => {
    const r = parsePassScreen(screen({ first: "Mary Ann", last: "O'Brien Walsh" }), TODAY)!;
    expect([r.firstName, r.lastName]).toEqual(["Mary Ann", "O'Brien Walsh"]);
  });
  it.each(["31/02/1990", "08/05/2030", "-", "8/5"])("data %s fica vazia", (dob) => {
    expect(parsePassScreen(screen({ dob }), TODAY)!.dateOfBirth).toBeNull();
  });
  it.each(["-", "9O0123", "12 34"])("PASS ID %s fica vazio", (pass) => {
    expect(parsePassScreen(screen({ pass }), TODAY)!.passId).toBeNull();
  });
  it.each(["-", "R0wan", "|"])("nome %s fica vazio", (first) => {
    expect(parsePassScreen(screen({ first }), TODAY)!.firstName).toBeNull();
  });
  it("palavra com confiança abaixo de 60 deixa só aquele campo vazio", () => {
    const list = screen().map((w) => (w.text === "Ellis" ? { ...w, confidence: 40 } : w));
    expect(parsePassScreen(list, TODAY)).toEqual({ ...ROWAN, lastName: null });
  });
  it("valor que o leitor não devolveu não é trocado pelo rótulo ou valor seguinte", () => {
    expect(parsePassScreen(without(screen(), "Rowan"), TODAY)).toEqual({ ...ROWAN, firstName: null });
  });
  it("tela em uma coluna só e tela com o dobro do tamanho dão o mesmo resultado", () => {
    expect(parsePassScreen(narrow(), TODAY)).toEqual(ROWAN);
    expect(parsePassScreen(screen().map((w) => ({ ...w, x0: w.x0 * 2, x1: w.x1 * 2, y0: w.y0 * 2, y1: w.y1 * 2 })), TODAY)).toEqual(ROWAN);
  });
  it("letra medida mais baixa (rótulo sem perna, como Last Name) não perde o valor de baixo nem pega o da linha seguinte", () => {
    const low = (list: OcrWord[]) => list.map((w) => ({ ...w, y1: w.y0 + 9 })); // valor a 2,7 alturas; próximo rótulo a 7,1
    expect(parsePassScreen(low(screen()), TODAY)).toEqual(ROWAN);
    expect(parsePassScreen(low(without(screen(), "Ellis")), TODAY)).toEqual({ ...ROWAN, lastName: null });
  });
  it("a ordem das palavras não importa", () => {
    expect(parsePassScreen([...screen()].reverse(), TODAY)).toEqual(ROWAN);
  });
  it("outra imagem devolve null", () => {
    expect(parsePassScreen([], TODAY)).toBeNull();
    expect(parsePassScreen(words("Residents First Name Surname", 30, 30), TODAY)).toBeNull();
  });
  it("falta de um rótulo é aceita; falta de dois não", () => {
    expect(parsePassScreen(without(screen(), "Last"), TODAY)).toEqual({ ...ROWAN, lastName: null });
    expect(parsePassScreen(without(screen(), "Last", "Birth:"), TODAY)).toBeNull();
  });
});
