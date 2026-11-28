import { describe, expect, it } from "vitest";
import { normalizeReportCode, parseReportCode, reportHref, REPORT_CODE_RE } from "./reportCode";

describe("código de report", () => {
  it("normaliza, valida o formato e monta o link", () => {
    expect(normalizeReportCode("  ams261128003 ")).toBe("AMS261128003");
    expect(REPORT_CODE_RE.test("AMS261128003")).toBe(true);
    for (const bad of ["AMS26112803", "AM261128003", "ams261128003", "AMS2611280031", ""]) expect(REPORT_CODE_RE.test(bad)).toBe(false);
    expect(reportHref("cnl261128010")).toBe("/handover?code=CNL261128010");
  });
  it("lê prefixo, data e ordem do dia", () => {
    expect(parseReportCode("AMS261128003")).toEqual({ prefix: "AMS", date: "28/11/2026", seq: 3 });
    expect(parseReportCode("lixo")).toBeNull();
  });
});
