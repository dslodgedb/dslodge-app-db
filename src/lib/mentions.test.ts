import { describe, expect, it } from "vitest";
import { hasMention, insertMention, keptTargets, mentionRanges, mentionTrigger, placeLabel, type MentionKind } from "./mentions";

const trig = (t: string) => mentionTrigger(t, t.length);

describe("when the menu opens", () => {
  it("@ no cursor, inclusive com acentos", () => {
    expect(mentionTrigger("Falei com @Seá", 14)).toEqual({ kind: "@", query: "Seá", start: 10 });
    expect(trig("@")).toMatchObject({ kind: "@", query: "" });
    expect(trig("email a@b")).toBeNull();
    expect(mentionTrigger("sem menção", 10)).toBeNull();
  });
  it.each(["a@b.ie", "28/12/2026", "Careful !", "Careful !\n", "Stop!", "Stop!!", "and/or", "C#4", "room #1A ok", "/warning", "# ", "#1A. "])("%j does not open the menu", (t) => expect(trig(t)).toBeNull());
  it("# opens at once, ! after one character", () => {
    expect(trig("see #")).toMatchObject({ kind: "#", query: "" });
    expect(trig("see !")).toBeNull();
    expect(trig("see !A")).toMatchObject({ kind: "!", query: "A" });
  });
  it("after a line break or an open bracket", () => {
    expect(trig("done\n#1")).toMatchObject({ query: "1", start: 5 });
    expect(trig("lamp (#1")).toMatchObject({ query: "1", start: 6 });
  });
  it("'#Room 4' accepts one space after Room", () => {
    expect(trig("lamp in #Room 4")).toMatchObject({ query: "Room 4" });
    expect(trig("lamp in #Apt 1")).toMatchObject({ query: "Apt 1" });
    expect(trig("lamp in #Room 4 is")).toBeNull();
  });
});

describe("the chosen label in the text", () => {
  it("troca a consulta pelo nome escolhido", () => {
    expect(insertMention("Falei com @Se hoje", 13, { kind: "@", start: 10 }, "Seán Byrne")).toEqual({ text: "Falei com @Seán Byrne  hoje", caret: 22 });
  });
  it("inserting in the middle keeps the text after the caret", () => {
    expect(insertMention("Lamp in #1 is broken", 10, { kind: "#", start: 8 }, "1A")).toEqual({ text: "Lamp in #1A  is broken", caret: 12 });
  });
  it("whole labels only", () => {
    expect(hasMention("in #1AB", "#", "1A")).toBe(false);
    expect(hasMention("in #1A.", "#", "1A")).toBe(true);
    expect(hasMention("#1AB then #1A", "#", "1A")).toBe(true);
    expect(hasMention("@Anna", "@", "Ann")).toBe(false);
    expect(hasMention("@Ann-Marie", "@", "Ann")).toBe(false);
    expect(hasMention("@Ann's bed", "@", "Ann")).toBe(true);
  });
  it("the label of a place: Room, Apt", () => expect([placeLabel("room", "4"), placeLabel("apartment", "1")]).toEqual(["Room 4", "Apt 1"]));
});

describe("keptTargets", () => {
  const p = (kind: MentionKind, label: string | null, target: { staff_id: string } | { bed_id: string } | { resident_id: string }) => ({ kind, label, target });
  const list = [p("@", "Ana", { resident_id: "r1" }), p("@", "Gestão", { staff_id: "s1" }), p("@", null, { resident_id: "r2" })];
  it("mantém só quem continua no texto e preserva nomes desconhecidos", () => {
    expect(keptTargets(list, "Hi @Gestão")).toEqual([{ staff_id: "s1" }, { resident_id: "r2" }]);
    expect(keptTargets(list, "@Ana and @Gestão")).toHaveLength(3);
  });
  it("a short name inside a longer chosen one does not count", () => {
    const two = [p("@", "Rafa", { staff_id: "s1" }), p("@", "Rafa Silva", { resident_id: "r1" })];
    expect(keptTargets(two, "with @Rafa Silva")).toEqual([{ resident_id: "r1" }]);
    expect(keptTargets(two, "@Rafa and @Rafa Silva")).toEqual([{ staff_id: "s1" }, { resident_id: "r1" }]);
  });
  it("two people with the same name both stay", () => {
    expect(keptTargets([p("@", "Ana", { resident_id: "r1" }), p("@", "Ana", { resident_id: "r2" })], "@Ana")).toHaveLength(2);
  });
});

describe("mentionRanges", () => {
  const slices = (text: string, list: [MentionKind, string][]) => mentionRanges(text, list.map(([kind, label]) => ({ kind, label }))).map((r) => text.slice(r.start, r.end));
  it("longest label wins", () => expect(slices("@Rafa Silva met @Rafa", [["@", "Rafa"], ["@", "Rafa Silva"]])).toEqual(["@Rafa Silva", "@Rafa"]));
  it("the three kinds, in the order of the text, each with its index in the list", () => {
    expect(mentionRanges("!AMS261228001 in #1A by @Ana", [{ kind: "@", label: "Ana" }, { kind: "#", label: "1A" }, { kind: "!", label: "AMS261228001" }]).map((r) => [r.start, r.kind, r.index])).toEqual([[0, "!", 2], [17, "#", 1], [24, "@", 0]]);
  });
  it("typed text without a link gets no highlight; e-mails, dates and / stay plain", () => {
    expect(slices("call @Bob on 12/06, a/b", [["@", "Ana"]])).toEqual([]);
    expect(slices("write to office@Ana.ie", [["@", "Ana"]])).toEqual([]);
    expect(slices("room #1AB", [["#", "1A"]])).toEqual([]);
  });
  it("a link with an unknown name is ignored; two people with the same name take one place each", () => {
    expect(mentionRanges("@Ana", [{ kind: "@", label: null }])).toEqual([]);
    expect(mentionRanges("@Ana and @Ana", [{ kind: "@", label: "Ana" }, { kind: "@", label: "Ana" }]).map((r) => r.index)).toEqual([0, 1]);
  });
});
