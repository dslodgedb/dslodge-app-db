import { describe, expect, it } from "vitest";
import { audiences, clock, documents, languages, lessons, type Procedure } from "./procedures";

const item = (p: Partial<Procedure> & Pick<Procedure, "code">): Procedure => ({ id: p.code + (p.language ?? "en") + (p.audience ?? "porter"), audience: "porter", language: "en", kind: "video", position: 1, extra: false, title: p.code, moment: "", subtitle: "", steps: [], reminders: [], path: "", seconds: 30, bytes: 1, ...p });
const items = [
  item({ code: "PX01", position: 101, extra: true, moment: "Extra", title: "Late rounds" }),
  item({ code: "P03", position: 3, moment: "Fixed times", title: "Welfare Check", steps: ["Click the time of the round"] }),
  item({ code: "P01", position: 1, moment: "Overview", title: "The shift at a glance", reminders: ["Ask the Manager"] }),
  item({ code: "P04", position: 4, moment: "Fixed times", title: "Check-In List" }),
  item({ code: "GUIDE", kind: "document", position: 2 }), item({ code: "HANDBOOK", kind: "document", position: 1 }),
  item({ code: "HANDBOOK", kind: "document", language: "pl" }), item({ code: "HANDBOOK", kind: "document", language: "pt" }),
  item({ code: "M01", audience: "manager" }), item({ code: "HANDBOOK", audience: "manager", kind: "document" }),
  item({ code: "O01", audience: "owner" }),
];
const shape = (q: string) => lessons(items, "porter", q).map((g) => [g.moment, g.items.map((i) => i.code)]);

describe("procedures", () => {
  it("lists only the audiences that came, Porters first", () => {
    expect(audiences([...items].reverse())).toEqual(["porter", "manager", "owner"]);
    expect(audiences(items.filter((i) => i.audience === "porter"))).toEqual(["porter"]);
  });
  it("offers only the languages of the written material, English first", () => {
    expect(languages(items, "porter")).toEqual(["en", "pt", "pl"]);
    expect(languages(items, "manager")).toEqual(["en"]);
    expect(languages(items, "owner")).toEqual([]);
  });
  it("gives the documents of one language, handbook before guide", () => {
    expect(documents(items, "porter", "en").map((d) => d.code)).toEqual(["HANDBOOK", "GUIDE"]);
    expect(documents(items, "porter", "pl").map((d) => d.code)).toEqual(["HANDBOOK"]);
  });
  it("groups the lessons by moment, in order, with Extra last and no document", () => expect(shape("")).toEqual([["Overview", ["P01"]], ["Fixed times", ["P03", "P04"]], ["Extra", ["PX01"]]]));
  it("keeps Extra last even with a low position", () => expect(lessons([item({ code: "X", extra: true, position: 0, moment: "Extra" }), ...items], "porter", "").at(-1)!.moment).toBe("Extra"));
  it("searches the title, the moment, the steps and the reminders", () => {
    expect(shape("welfare")).toEqual([["Fixed times", ["P03"]]]);
    expect(shape("fixed")).toEqual([["Fixed times", ["P03", "P04"]]]);
    expect(shape("click round")).toEqual([["Fixed times", ["P03"]]]);
    expect(shape("manager")).toEqual([["Overview", ["P01"]]]);
    expect(shape("zzz")).toEqual([]);
  });
  it("writes the length as minutes and seconds", () => expect([clock(65), clock(44), clock(59.6)]).toEqual(["1:05", "0:44", "1:00"]));
});
