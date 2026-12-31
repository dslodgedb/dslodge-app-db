import { describe, expect, it } from "vitest";
import { nextSort, sortResidents, type Sort, type SortKey } from "./residentsSort";

const people = [
  { n: "Zoe Byrne", last: "Byrne Zoe", pass: "18182", bed: "10A" },
  { n: "Adam Byrne-Kelly", last: "Byrne-Kelly Adam", pass: null, bed: "2A" },
  { n: "Ólafur Ábel", last: "Ábel Ólafur", pass: "115643", bed: "Apt1A" },
  { n: "Mia Cole", last: "cole Mia", pass: "9886", bed: "1B" },
];
const get = (p: (typeof people)[number], k: SortKey) => (k === "last" ? p.last : k === "pass" ? p.pass : k === "bed" ? p.bed : p.n);
const by = (key: SortKey, dir: Sort["dir"]) => sortResidents(people, { key, dir }, get);

describe("ordem dos residentes", () => {
  it("sobrenome sem acento e sem maiúsculas", () => expect(by("last", "asc").map((p) => p.n)).toEqual(["Ólafur Ábel", "Zoe Byrne", "Adam Byrne-Kelly", "Mia Cole"]));
  it("PASS ID é número, não texto", () => expect(by("pass", "asc").map((p) => p.pass)).toEqual(["9886", "18182", "115643", null]));
  it("vazio fica no fim também na ordem inversa", () => expect(by("pass", "desc").map((p) => p.pass)).toEqual(["115643", "18182", "9886", null]));
  it("camas na ordem da casa", () => expect(by("bed", "asc").map((p) => p.bed)).toEqual(["1B", "2A", "10A", "Apt1A"]));
  it("não mexe na lista recebida", () => { const a = [...people]; by("first", "desc"); expect(people).toEqual(a); });
  it("clicar de novo inverte; outra coluna começa do início, e saída pela mais recente", () => {
    expect(nextSort({ key: "last", dir: "asc" }, "last")).toEqual({ key: "last", dir: "desc" });
    expect(nextSort({ key: "last", dir: "desc" }, "pass")).toEqual({ key: "pass", dir: "asc" });
    expect(nextSort({ key: "last", dir: "asc" }, "exit")).toEqual({ key: "exit", dir: "desc" });
  });
});
