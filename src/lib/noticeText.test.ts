import { describe, expect, it } from "vitest";
import { applyStyle, parseNotice, plainNotice, serializeNotice, spliceText } from "./noticeText";

const rt = (s: string) => serializeNotice(parseNotice(s));
describe("texto formatado do Notice Board", () => {
  it("aviso antigo, sem formatação, continua igual", () => {
    for (const s of ["Fire drill on Friday.", "a\nb  c", "[note] array[0] [/x] \\ ok", ""]) { expect(plainNotice(s)).toBe(s); expect(rt(s)).toBe(s); }
  });
  it("lê e regrava estilos", () => {
    const s = "Hi [b red]fire[/] and [yellow-mark big]now[/]!";
    expect(parseNotice(s)).toEqual([{ text: "Hi ", style: {} }, { text: "fire", style: { b: true, color: "red" } }, { text: " and ", style: {} }, { text: "now", style: { big: true, mark: "yellow" } }, { text: "!", style: {} }]);
    expect(plainNotice(rt(s))).toBe("Hi fire and now!");
    expect(rt(rt(s))).toBe(rt(s));
  });
  it("marcação digitada pela pessoa é só texto", () => {
    for (const t of ["[b]x[/]", "\\[red]", "[/]", "\\\\[b]", "[[b]]"]) {
      const s = serializeNotice([{ text: t, style: {} }]);
      expect(parseNotice(s)).toEqual([{ text: t, style: {} }]);
      expect(plainNotice(serializeNotice([{ text: t, style: { b: true } }]))).toBe(t);
    }
  });
  it("aplica só no trecho; repetir desfaz; cor e destaque se substituem", () => {
    const runs = parseNotice("Fire drill Friday");
    const red = applyStyle(runs, 5, 10, "color", "red");
    expect(serializeNotice(red)).toBe("Fire [red]drill[/] Friday");
    expect(serializeNotice(applyStyle(red, 5, 10, "color", "red"))).toBe("Fire drill Friday");
    expect(serializeNotice(applyStyle(red, 5, 10, "mark", "yellow"))).toBe("Fire [yellow-mark]drill[/] Friday");
    expect(serializeNotice(applyStyle(red, 0, 17, "b"))).toBe("[b]Fire [/][b red]drill[/][b] Friday[/]");
    expect(serializeNotice(applyStyle(red, 0, 17, "clear"))).toBe("Fire drill Friday");
  });
  it("inserir texto herda o estilo de onde está", () => {
    expect(serializeNotice(spliceText(parseNotice("a[b]bc[/]"), 2, 2, "X"))).toBe("a[b]bXc[/]");
    expect(plainNotice(serializeNotice(spliceText(parseNotice("abc"), 1, 3, "\n")))).toBe("a\n");
  });
  it("ida e volta com textos e estilos aleatórios", () => {
    let seed = 7; const r = (n: number) => (seed = (seed * 16807) % 2147483647) % n;
    const al = ["[", "]", "/", "\\", "b", "red", " ", "\n", "é", "😀", "[/]", "[b]"];
    for (let i = 0; i < 2000; i++) {
      const text = Array.from({ length: r(9) + 1 }, () => al[r(al.length)]).join("");
      const a = r(text.length + 1), b = a + r(text.length - a + 1);
      let runs = applyStyle([{ text, style: {} }], a, b, "b"); runs = applyStyle(runs, r(text.length), text.length, "color", "blue");
      expect(parseNotice(serializeNotice(runs))).toEqual(runs);
    }
  });
});
