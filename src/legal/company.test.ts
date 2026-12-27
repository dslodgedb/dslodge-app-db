import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { COMPANY, legalReady, missingFacts, type Company } from "./company";
import { DEVICE_STORAGE, legalDocs } from "./text";

const full: Company = {
  approved: true, effectiveFrom: "2027-01-01", legalName: "Example Ltd", legalForm: "private company limited by shares", registrationNumber: "000000",
  registeredIn: "Ireland", registeredOffice: "1 Example Street", privacyEmail: "privacy@example.com", phone: null, dpo: null, jointController: null,
  retention: { residents: "1 year", incidents: "1 year", staff: "3 years", audit: "1 year" },
};
describe("páginas legais", () => {
  it("só ficam prontas com todos os fatos e a aprovação do dono", () => {
    expect(legalReady(full)).toBe(true);
    expect(legalReady({ ...full, approved: false })).toBe(false);
    expect(legalReady({ ...full, registrationNumber: " " })).toBe(false);
    expect(missingFacts({ ...full, retention: { ...full.retention, staff: null } })).toEqual(["retention.staff"]);
  });
  it("prontas, não têm lacuna [assim]; em rascunho, têm", () => {
    expect(JSON.stringify(legalDocs(full))).not.toMatch(/\[[a-z ]+\]/);
    if (!legalReady(COMPANY)) expect(JSON.stringify(legalDocs(COMPANY))).toContain("[company name]");
  });
  it("a lista do aparelho cobre todas as chaves gravadas pelo código", () => {
    const files = (d: string): string[] => readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? files(join(d, e.name)) : [join(d, e.name)]));
    const code = files("src").filter((f) => /\.tsx?$/.test(f) && !/test|extension|legal/.test(f)).map((f) => readFileSync(f, "utf8")).filter((s) => /(local|session)Storage|storageKey/.test(s)).join("\n");
    const keys = [...code.matchAll(/(?:KEY = |storageKey: |Storage\.\w+Item\()"([a-z][\w.]+)"/g)].map((m) => m[1]);
    const listed = DEVICE_STORAGE.map((d) => d.key).join(", ");
    expect(new Set(keys).size).toBeGreaterThanOrEqual(12);
    for (const k of keys) expect(listed).toContain(k);
  });
  it("não há rastreador nem script de terceiros", () => {
    expect(readFileSync("index.html", "utf8")).not.toMatch(/https?:\/\//);
    expect(readFileSync("package.json", "utf8")).not.toMatch(/analytics|gtag|segment|hotjar|sentry|posthog|mixpanel/i);
  });
});
