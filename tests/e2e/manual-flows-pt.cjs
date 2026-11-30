// Prints dos fluxos (diálogos, códigos de report) do manual em português, com dados FICTÍCIOS (API local).
// Roda DEPOIS de manual-shots-pt.cjs. Uso: OUTDIR=docs/manual/shots-pt node tests/e2e/manual-flows-pt.cjs [filtro]
const { chromium } = require("playwright");
const fs = require("fs");
const BASE = process.env.E2E_BASE_URL ?? "http://localhost:4173";
const OUT = process.env.OUTDIR ?? "docs/manual/shots-pt";
const ONLY = process.argv[2] ? new RegExp(process.argv[2]) : null;
fs.mkdirSync(OUT, { recursive: true });
const V = { width: 1366, height: 980 };

async function login(browser, email, viewport = V) {
  const ctx = await browser.newContext({ viewport, deviceScaleFactor: 1.5, locale: "en-IE", timezoneId: "Europe/Dublin" });
  const p = await ctx.newPage();
  await p.addInitScript(() => { try { localStorage.setItem("ui.theme", "light"); } catch {} });
  p.on("pageerror", (e) => console.log("pageerror", String(e).slice(0, 140)));
  await p.goto(BASE);
  await p.getByLabel("Email").fill(email);
  await p.getByLabel("Password").fill("Demo-2026-local");
  await p.getByRole("button", { name: "Sign in" }).click();
  await p.locator(".content").waitFor({ timeout: 30000 });
  await p.waitForTimeout(2000);
  return p;
}
const dismiss = async (p) => {
  for (let i = 0; i < 8; i++) {
    const r = p.getByRole("button", { name: /Remind me in 24 h/ });
    const l = p.getByRole("button", { name: /^Later$/ });
    if (await r.count()) { await r.first().click().catch(() => {}); await p.waitForTimeout(500); continue; }
    if (await l.count()) { await l.first().click().catch(() => {}); await p.waitForTimeout(500); continue; }
    break;
  }
};
const go = async (p, path, house = "Amiens") => {
  await p.goto(BASE + path); await p.waitForTimeout(2200); await dismiss(p);
  await p.getByRole("radio", { name: new RegExp("^" + house) }).first().click({ timeout: 2500 }).catch(() => {}); await p.waitForTimeout(1200);
};
const snap = async (p, name, o = {}) => {
  if (ONLY && !ONLY.test(name)) return;
  await p.waitForTimeout(o.wait ?? 600);
  await p.screenshot({ path: `${OUT}/${name}.png`, fullPage: !!o.full });
  console.log("ok", name);
};
const step = async (label, fn) => { try { return await fn(); } catch (e) { console.log("FALHOU", label, String(e).split("\n")[0].slice(0, 170)); return null; } };
const dlg = (p) => p.getByRole("dialog").first();
const pickResident = async (d, name) => {
  const sel = d.getByLabel("Resident");
  const opts = await sel.locator("option").allInnerTexts();
  const hit = opts.find((t) => t.includes(name));
  await sel.selectOption({ label: hit });
};
const codeIn = async (d) => (await d.locator("code").first().innerText()).trim();

(async () => {
  const b = await chromium.launch();
  const a = await login(b, "sean.murphy@demo.ds-lodge.test");

  // ---- Handover: nova nota com código
  await step("nota", async () => {
    await go(a, "/handover");
    await a.getByPlaceholder(/Write an entry/).fill("Resident in room 2 asked for an extra blanket. Delivered at 07:50.");
    await a.getByRole("button", { name: "General" }).first().click().catch(() => {});
    await snap(a, "11b-handover-nova-nota");
    await a.getByRole("button", { name: "Save Entry" }).click();
    await a.waitForTimeout(1200);
    await snap(a, "11c-handover-nota-registrada");
  });

  // ---- Warning: diálogo, pop-up do código (sem poder fechar) e confirmação
  let warnCode;
  await step("warning", async () => {
    await go(a, "/warnings");
    await a.getByRole("button", { name: "New Warning" }).click(); await a.waitForTimeout(800);
    const d = dlg(a);
    await pickResident(d, "Felipe Tkachenko");
    await d.getByLabel(/What happened/).fill("Noise in the corridor after 23:00, second reminder.");
    await snap(a, "09b-warning-novo");
    await d.locator("button.primary, button[type=submit]").last().click(); await a.waitForTimeout(1500);
    const pop = dlg(a);
    warnCode = await codeIn(pop);
    await snap(a, "09c-warning-codigo");
    await pop.getByLabel(/Type the report code again/).fill(warnCode);
    await pop.getByRole("button", { name: "Confirm" }).click(); await a.waitForTimeout(1200);
    await snap(a, "09d-warnings-lista");
  });

  // ---- Final Warning que fica sem confirmar (a pessoa fecha a página) → ponto de atenção
  await step("final warning sem confirmar", async () => {
    await go(a, "/warnings");
    await a.getByRole("button", { name: "New Warning" }).click(); await a.waitForTimeout(800);
    const d = dlg(a);
    await pickResident(d, "Yusuf Oliveira");
    await d.getByLabel(/^Type/).selectOption({ index: 1 }).catch(() => {});
    await d.getByLabel(/What happened/).fill("Smoking in the room again after a written warning.");
    await d.locator("button.primary, button[type=submit]").last().click(); await a.waitForTimeout(1500);
  });
  await step("recarrega sem confirmar", async () => { await go(a, "/warnings"); await snap(a, "09e-warning-nao-confirmado"); });

  // ---- Manutenção
  await step("manutenção", async () => {
    await go(a, "/maintenance");
    await a.getByRole("button", { name: "New Maintenance Request" }).click(); await a.waitForTimeout(800);
    const d = dlg(a);
    await d.getByLabel("Where").fill("Room 6 — bathroom");
    await d.getByLabel("What happened").fill("Shower drain blocked, water not draining.");
    await d.getByRole("button", { name: "Urgent" }).click().catch(() => {});
    await snap(a, "12c-manutencao-preenchida");
    await d.getByRole("button", { name: "Save" }).click(); await a.waitForTimeout(1500);
    await snap(a, "12d-manutencao-codigo");
  });

  // ---- Geladeira fora da faixa
  await step("geladeira", async () => {
    await go(a, "/fridge");
    await a.locator('input[inputmode="decimal"], input[type="number"], input[step]').first().fill("9.5");
    await snap(a, "13b-geladeira-leitura");
    await a.getByRole("button", { name: /New Reading/ }).click(); await a.waitForTimeout(1500);
    await snap(a, "13c-geladeira-codigo");
  });
  await step("geladeira fecha", async () => { await dlg(a).getByRole("button", { name: "Done" }).click(); await a.waitForTimeout(600); });

  // ---- Perfil do morador: Cancel Bed
  await step("cancel bed", async () => {
    await go(a, "/residents");
    await a.getByRole("link", { name: "Ihor Azizi" }).first().click(); await a.waitForTimeout(2500); await dismiss(a);
    await a.getByRole("button", { name: "Cancel Bed" }).click(); await a.waitForTimeout(900);
    const d = dlg(a);
    await d.locator("textarea, input[type=text]").first().fill("Resident left without notice; bed needed for a new admission.");
    await snap(a, "04b-cancel-bed");
    await d.locator("button.danger, button.primary").last().click(); await a.waitForTimeout(1500);
    await snap(a, "04c-cancel-bed-codigo");
    await dlg(a).getByRole("button", { name: "Done" }).click().catch(() => {});
  });

  // ---- Desativar Final Warning (Connolly já tem um ativo), com o código original
  await step("deactivate fw", async () => {
    await go(a, "/warnings", "Connolly");
    await a.getByRole("button", { name: /Deactivate Final Warning/ }).first().click(); await a.waitForTimeout(900);
    await dlg(a).locator("textarea").first().fill("Resident completed the agreed plan; reviewed with the manager.");
    await snap(a, "09f-final-warning-desativar");
  });
  await a.keyboard.press("Escape");

  // ---- Home com pontos de atenção + Handover com códigos + busca por código
  await step("home atenção", async () => {
    await go(a, "/");
    const tile = a.locator('article[aria-label="Needs attention"]').first();
    await tile.scrollIntoViewIfNeeded(); await a.waitForTimeout(500);
    await snap(a, "01c-home-atencao");
  });
  await step("handover códigos", async () => {
    await go(a, "/handover");
    await a.getByRole("button", { name: /^Notes$/ }).first().click().catch(() => {});
    await snap(a, "11d-handover-codigos", { full: true });
    if (warnCode) {
      await a.getByLabel("Report code").fill(warnCode);
      await a.getByRole("button", { name: "Open" }).first().click(); await a.waitForTimeout(2200);
      await a.locator(".is-highlighted").first().scrollIntoViewIfNeeded().catch(() => {}); await a.waitForTimeout(600);
      await snap(a, "11e-handover-busca-codigo");
    }
  });

  // ---- Telas que dependem de dados novos
  await step("perfil com ocorrências", async () => {
    await go(a, "/residents");
    await a.getByRole("link", { name: "Felipe Tkachenko" }).first().click(); await a.waitForTimeout(2500); await dismiss(a);
    await snap(a, "04d-perfil-ocorrencias", { full: true });
  });
  await step("nova ausência", async () => {
    await go(a, "/absences");
    await a.getByRole("button", { name: "New Absence" }).click(); await a.waitForTimeout(800);
    await pickResident(dlg(a), "Eoin Kavanagh");
    await snap(a, "07b-absence-new");
  });
  await a.keyboard.press("Escape");
  await step("nova entrega", async () => { await go(a, "/deliveries"); await a.getByRole("button", { name: "New Delivery" }).click(); await a.waitForTimeout(900); await snap(a, "14b-delivery-new"); });
  await a.keyboard.press("Escape");
  await step("novo turno", async () => { await go(a, "/rota"); await a.getByRole("button", { name: /New Shift/ }).first().click(); await a.waitForTimeout(900); await snap(a, "18b-rota-novo-turno"); });
  await a.keyboard.press("Escape");
  await step("novo usuário", async () => { await go(a, "/users"); await a.getByRole("button", { name: "New User" }).click(); await a.waitForTimeout(900); await snap(a, "23b-novo-usuario"); });
  await a.keyboard.press("Escape");
  await step("novo pedido", async () => { await go(a, "/purchases"); await a.getByRole("button", { name: /New Order/ }).first().click(); await a.waitForTimeout(900); await snap(a, "19b-novo-pedido"); });
  await a.keyboard.press("Escape");
  await step("pedido criado", async () => {
    await go(a, "/purchases");
    await a.getByRole("button", { name: /New Order/ }).first().click(); await a.waitForTimeout(900);
    await dlg(a).getByRole("button", { name: "Create order" }).click(); await a.waitForTimeout(2500);
    await snap(a, "19c-pedido", { full: true });
  });
  await step("registros em abas", async () => {
    for (const [n, q] of [["25c-registers-rooms", "?tab=registers&reg=rooms"], ["25d-registers-houses", "?tab=registers&reg=houses"]]) { await go(a, "/settings" + q); await snap(a, n); }
  });
  await b.close();
})().catch((e) => { console.error(e); process.exit(1); });
