import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// O Linux sorteia portas de saída a partir de 32768: um banco publicado nessa faixa
// às vezes encontra a porta ocupada e o CI cai antes do primeiro teste.
const FIRST_RANDOM_PORT = 32768;

describe.each(["ci.yml", "mass.yml"])("banco de testes em %s", (file) => {
  const yml = readFileSync(`.github/workflows/${file}`, "utf8");
  const port = Number(/- (\d+):5432/.exec(yml)?.[1]);

  it("usa uma porta fora da faixa sorteada pelo sistema", () => {
    expect(port).toBeGreaterThan(1024);
    expect(port).toBeLessThan(FIRST_RANDOM_PORT);
  });

  it("aponta os testes e o preparo do banco para a mesma porta", () => {
    expect(yml).toContain(`LOCAL_PG_URL: postgresql://postgres@localhost:${port}`);
    const used = [...yml.matchAll(/ -p (\d+) /g)].map((m) => Number(m[1]));
    expect(used).toHaveLength(2);
    expect(new Set(used)).toEqual(new Set([port]));
  });
});
