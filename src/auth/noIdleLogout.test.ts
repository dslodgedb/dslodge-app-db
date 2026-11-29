import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// Os usuários nunca são deslogados por inatividade: não pode haver temporizador de ociosidade na autenticação.
describe("sessão sem encerramento por inatividade", () => {
  it("o AuthProvider não tem temporizador de inatividade nem lê o parâmetro antigo", () => {
    const src = readFileSync("src/auth/AuthProvider.tsx", "utf8");
    expect(src).not.toMatch(/session_idle_minutes|idleSignedOut|ACTIVITY_EVENTS/);
  });
});
