// As telas carregam sob demanda (React.lazy); só o essencial do login e a folha offline ficam no pacote inicial.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const app = readFileSync("src/App.tsx", "utf8");
const eager = (name: string) => new RegExp(`^import \\{[^}]*\\b${name}\\b[^}]*\\} from "@/pages/`, "m").test(app);

describe("code splitting", () => {
  it("telas pesadas não são importadas de forma estática", () => {
    for (const p of ["Handover", "Reports", "Users", "Rota", "Purchases", "Hours", "Audit", "Settings", "Linen", "ResidentProfile"]) {
      expect(eager(p), `${p} deveria ser lazy`).toBe(false);
    }
  });
  it("login, troca de senha, código e a folha offline continuam no pacote inicial", () => {
    for (const p of ["Login", "EmailCode", "ChangePassword", "ContinuityOffline"]) expect(eager(p), `${p} deveria ser estático`).toBe(true);
  });
  it("há um Suspense para as rotas lazy", () => {
    expect(app + readFileSync("src/components/Layout.tsx", "utf8")).toMatch(/<Suspense/);
  });
  it("o gerador de PDF só carrega quando alguém exporta", () => {
    const reports = readFileSync("src/pages/Reports.tsx", "utf8");
    expect(reports).toMatch(/import\("@\/lib\/reportPdf"\)/);
    expect(reports).not.toMatch(/^import (?!type)[^;]*reportPdf/m);
  });
});
