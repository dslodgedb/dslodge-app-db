import { expect, it } from "vitest";
import { exportRows } from "./residentExport";
it("uma linha por campo, com seção e número do registro", () => {
  expect(exportRows({ no_shows: [{ day: "2026-12-01", status: "confirmed" }], stays: null })).toEqual([
    ["Section", "Record", "Field", "Value"], ["no shows", "1", "day", "2026-12-01"], ["no shows", "1", "status", "confirmed"],
  ]);
});
