// Prints do manual em português (interface em inglês, tema claro) contra o app local com dados FICTÍCIOS.
// Pré-requisitos: banco demo semeado, `node scripts/local-api.mjs`, app construído para http://localhost:54321
// e servido em :4173 (vite preview). Uso: OUTDIR=docs/manual/shots-pt node tests/e2e/manual-shots-pt.cjs [filtro]
const { chromium } = require("playwright");
const fs = require("fs");
const BASE = process.env.E2E_BASE_URL ?? "http://localhost:4173";
const OUT = process.env.OUTDIR ?? "docs/manual/shots-pt";
const PW = "Demo-2026-local";
const ONLY = process.argv[2] ? new RegExp(process.argv[2]) : null;
fs.mkdirSync(OUT, { recursive: true });

async function session(browser, email, viewport, theme = "light") {
  const ctx = await browser.newContext({ viewport, deviceScaleFactor: 1.5, locale: "en-IE", timezoneId: "Europe/Dublin" });
  const p = await ctx.newPage();
  await p.addInitScript((t) => { try { localStorage.setItem("ui.theme", t); } catch {} }, theme);
  p.on("pageerror", (e) => console.log("pageerror", String(e).slice(0, 140)));
  p.addLocatorHandler(p.getByRole("dialog").filter({ hasText: /Tasks waiting for you/ }), async () => { await p.getByRole("button", { name: /^Later$/ }).click(); });
  p.addLocatorHandler(p.getByRole("dialog").filter({ hasText: /Deadline passed/ }), async (d) => { await d.getByRole("button", { name: /Remind me in 24 h/ }).click(); });
  await p.goto(BASE);
  await p.getByLabel("Email").fill(email);
  await p.getByLabel("Password").fill(PW);
  await p.getByRole("button", { name: "Sign in" }).click();
  await p.locator(".content").waitFor({ timeout: 30000 });
  await p.waitForTimeout(2000);
  return p;
}
// Fecha os lembretes automáticos (tarefas e prazos de manutenção) que abrem sozinhos ao carregar a tela.
const dismiss = async (p) => {
  for (let i = 0; i < 8; i++) {
    const r = p.getByRole("button", { name: /Remind me in 24 h/ });
    const l = p.getByRole("button", { name: /^Later$/ });
    if (await r.count()) { await r.first().click().catch(() => {}); await p.waitForTimeout(500); continue; }
    if (await l.count()) { await l.first().click().catch(() => {}); await p.waitForTimeout(500); continue; }
    break;
  }
};
const shot = async (p, name, path, o = {}) => {
  if (ONLY && !ONLY.test(name)) return;
  try {
    if (path) await p.goto(BASE + path);
    await p.waitForTimeout(o.wait ?? 2500);
    await dismiss(p);
    if (!o.keepHouse) { await p.getByRole("radio", { name: /^Amiens/ }).first().click({ timeout: 1500 }).catch(() => {}); await p.waitForTimeout(1200); }
    if (o.act) await o.act();
    await dismiss(p);
    await p.screenshot({ path: `${OUT}/${name}.png`, fullPage: !!o.full, ...(o.clip ? { clip: o.clip } : {}) });
    console.log("ok", name);
  } catch (e) { console.log("FALHOU", name, String(e).split("\n")[0].slice(0, 160)); }
};
const click = async (p, name, opts = {}) => { await p.getByRole(opts.role ?? "button", { name }).first().click({ timeout: 4000 }); await p.waitForTimeout(opts.wait ?? 900); };
const esc = async (p) => { await p.keyboard.press("Escape"); await p.waitForTimeout(500); };

(async () => {
  const b = await chromium.launch();
  const V = { width: 1366, height: 980 };
  const lo = await b.newContext({ viewport: V, deviceScaleFactor: 1.5, locale: "en-IE" });
  const lp = await lo.newPage();
  await lp.addInitScript(() => { try { localStorage.setItem("ui.theme", "light"); } catch {} });
  await lp.goto(BASE); await lp.waitForTimeout(1500);
  if (!ONLY || ONLY.test("00-login")) { await lp.screenshot({ path: `${OUT}/00-login.png` }); console.log("ok 00-login"); }
  await lo.close();

  const a = await session(b, "sean.murphy@demo.ds-lodge.test", V);
  // ---- páginas principais (Admin)
  await shot(a, "01-home", "/");
  await shot(a, "01b-home-baixo", "/", { full: true });
  await shot(a, "02-daily-tasks", "/tasks");
  await shot(a, "03-residents", "/residents");
  await shot(a, "03b-admit", "/residents", { act: async () => { await click(a, "Admit Resident"); } });
  await esc(a);
  await shot(a, "04-resident-profile", "/residents", { act: async () => { await a.locator("table a, .list a").first().click(); await a.waitForTimeout(3000); }, full: true });
  await shot(a, "05-room-check", "/sheet");
  await shot(a, "06-seen", "/seen");
  await shot(a, "07-absences", "/absences");
  await shot(a, "07b-absence-new", "/absences", { act: async () => { await click(a, /Register absence|New absence|Register/); } });
  await esc(a);
  const dia = (d) => async () => { await a.locator('input[type="date"]').first().fill(d); await a.waitForTimeout(2200); };
  await shot(a, "05b-welfare-check-ontem", "/sheet", { act: async () => { await dia("2026-11-29")(); await click(a, /Check 18:00/).catch(() => {}); await a.waitForTimeout(1500); } });
  await shot(a, "06b-seen-ontem", "/seen", { act: dia("2026-11-29") });
  await shot(a, "15b-dinner-ontem", "/dinner", { act: dia("2026-11-29") });
  await shot(a, "08-no-shows", "/no-shows");
  await shot(a, "09-warnings", "/warnings");
  await shot(a, "10-bed-map", "/beds");
  await shot(a, "11-handover", "/handover");
  await shot(a, "12-maintenance", "/maintenance");
  await shot(a, "12b-maintenance-new", "/maintenance", { act: async () => { await click(a, "New Maintenance Request"); } });
  await esc(a);
  await shot(a, "13-fridge", "/fridge");
  await shot(a, "14-deliveries", "/deliveries");
  await shot(a, "15-dinner", "/dinner");
  await shot(a, "17-notifications", "/notifications");
  await shot(a, "17b-continuity", "/continuity");
  await shot(a, "18-roster", "/rota");
  await shot(a, "19-purchases", "/purchases");
  await shot(a, "20-hours", "/hours");
  await shot(a, "21-holidays", "/vacations");
  await shot(a, "22-reports", "/reports");
  await shot(a, "23-people", "/users");
  await shot(a, "24-audit", "/audit", { act: async () => { await a.locator(".content").getByRole("button", { name: /^Welfare Check$/ }).first().click().catch(() => {}); await a.waitForTimeout(1800); } });
  await shot(a, "25-structure", "/settings?tab=registers");
  await shot(a, "25b-suppliers", "/settings?tab=registers&reg=suppliers");
  await shot(a, "26-settings", "/settings");
  for (const [n, label] of [["26b-settings-handover", /Handover/], ["26c-settings-system", /System/], ["26d-settings-notifications", /Notifications/]]) {
    await shot(a, n, "/settings", { act: async () => { await a.getByRole("tab", { name: label }).first().click().catch(async () => { await a.getByRole("button", { name: label }).first().click(); }); await a.waitForTimeout(1200); }, full: n.includes("system") });
  }
  await shot(a, "16-laundry", "/laundry", { keepHouse: true });
  await shot(a, "27-switch-house", "/", { keepHouse: true, act: async () => { await a.getByRole("radio", { name: /Connolly/ }).first().click().catch(() => {}); await a.waitForTimeout(2500); } });
  await shot(a, "28-dark", "/", { keepHouse: true, act: async () => { await a.getByRole("button", { name: /theme|dark|Dark/i }).first().click().catch(() => {}); await a.waitForTimeout(1200); } });
  // ---- Staff (conta de casa)
  const s = await session(b, "amiens.reception@demo.ds-lodge.test", V);
  await shot(s, "33-staff-home", "/", { keepHouse: true });
  await shot(s, "34-staff-menu", "/sheet", { keepHouse: true });
  const m = await session(b, "amiens.reception@demo.ds-lodge.test", { width: 390, height: 844 });
  await shot(m, "30-mobile-home", "/", { keepHouse: true });
  await shot(m, "31-mobile-handover", "/handover", { keepHouse: true });
  await shot(m, "32-mobile-room-check", "/sheet", { keepHouse: true });
  await b.close();
})().catch((e) => { console.error(e); process.exit(1); });
