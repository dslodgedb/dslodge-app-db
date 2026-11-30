// Auditoria de alinhamento: mede botões, campos e etiquetas lado a lado e aponta quem está torto ou com altura diferente.
// Roda contra o app local com dados FICTÍCIOS (scripts/local-api.mjs + vite preview em :4173).
// Uso: node tests/e2e/alignment-audit.cjs [rota,rota,...]
const { chromium } = require("playwright");
const BASE = process.env.E2E_BASE_URL ?? "http://localhost:4173";
const PAGES = (process.argv[2] ? process.argv[2].split(",") : [
  "/", "/handover", "/warnings", "/residents", "/sheet", "/seen", "/absences", "/no-shows", "/beds", "/maintenance", "/fridge",
  "/deliveries", "/dinner", "/laundry", "/notifications", "/rota", "/purchases", "/hours", "/vacations", "/reports", "/users", "/audit",
  "/settings", "/settings?tab=system", "/settings?tab=handover", "/settings?tab=registers", "/tasks", "/continuity",
]);

// Executado dentro da página: devolve problemas de alinhamento.
const probe = () => {
  const CONTROL = 'button, a.button-link, input:not([type=hidden]):not([type=checkbox]):not([type=radio]), select, [role=radio], .tag, .chip, .filter-chip, .round-chip';
  const vis = (e) => { const r = e.getBoundingClientRect(); const cs = getComputedStyle(e); return r.width > 4 && r.height > 4 && cs.visibility !== "hidden" && cs.display !== "none" && e.closest("[aria-hidden=true]") === null; };
  const name = (e) => `${e.tagName.toLowerCase()}${e.className && typeof e.className === "string" ? "." + e.className.trim().split(/\s+/).slice(0, 2).join(".") : ""}[${(e.getAttribute("aria-label") || e.textContent || e.placeholder || "").trim().replace(/\s+/g, " ").slice(0, 24)}]`;
  const issues = [];
  const parents = new Set();
  document.querySelectorAll(CONTROL).forEach((e) => { if (vis(e) && e.parentElement) parents.add(e.parentElement); });
  for (const p of parents) {
    const kids = [...p.children].filter((c) => c.matches(CONTROL) && vis(c));
    if (kids.length < 2) continue;
    // agrupa por linha (mesma faixa vertical)
    const rows = [];
    for (const k of kids) {
      const r = k.getBoundingClientRect();
      const row = rows.find((g) => Math.min(g.b, r.bottom) - Math.max(g.t, r.top) > Math.min(g.b - g.t, r.height) * 0.4);
      if (row) { row.items.push([k, r]); row.t = Math.min(row.t, r.top); row.b = Math.max(row.b, r.bottom); } else rows.push({ t: r.top, b: r.bottom, items: [[k, r]] });
    }
    for (const row of rows) {
      if (row.items.length < 2) continue;
      const centers = row.items.map(([, r]) => (r.top + r.bottom) / 2);
      const dc = Math.max(...centers) - Math.min(...centers);
      if (dc > 2.5) issues.push({ kind: "centro", delta: +dc.toFixed(1), where: name(p), items: row.items.map(([k]) => name(k)).slice(0, 4) });
      const hs = row.items.map(([, r]) => r.height);
      const dh = Math.max(...hs) - Math.min(...hs);
      const tags = new Set(row.items.map(([k]) => k.tagName + (k.matches(".tag, .chip, .filter-chip") ? "t" : "")));
      if (dh > 5 && tags.size === 1) issues.push({ kind: "altura", delta: +dh.toFixed(1), where: name(p), items: row.items.map(([k, r]) => `${name(k)}=${Math.round(r.height)}`).slice(0, 4) });
    }
  }
  // texto cortado / caixas estourando
  document.querySelectorAll("button, .tag, .chip, td, th, h1, h2, h3, label, p, span, a").forEach((e) => {
    if (!vis(e)) return;
    if (e.scrollWidth - e.clientWidth > 2 && getComputedStyle(e).overflowX !== "visible" && e.children.length === 0) issues.push({ kind: "corte", delta: e.scrollWidth - e.clientWidth, where: name(e), items: [] });
  });
  return issues;
};

(async () => {
  const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: 1366, height: 900 }, locale: "en-IE" });
  const p = await ctx.newPage();
  await p.addInitScript(() => { try { localStorage.setItem("ui.theme", "light"); } catch {} });
  await p.goto(BASE);
  await p.getByLabel("Email").fill("sean.murphy@demo.ds-lodge.test");
  await p.getByLabel("Password").fill("Demo-2026-local");
  await p.getByRole("button", { name: "Sign in" }).click();
  await p.locator(".content").waitFor({ timeout: 30000 });
  const dismiss = async () => { for (let i = 0; i < 8; i++) { const r = p.getByRole("button", { name: /Remind me in 24 h/ }); const l = p.getByRole("button", { name: /^Later$/ }); if (await r.count()) { await r.first().click().catch(() => {}); await p.waitForTimeout(400); continue; } if (await l.count()) { await l.first().click().catch(() => {}); await p.waitForTimeout(400); continue; } break; } };
  const total = {};
  for (const path of PAGES) {
    await p.goto(BASE + path); await p.waitForTimeout(2600); await dismiss();
    const issues = await p.evaluate(probe);
    total[path] = issues;
    console.log(`\n== ${path}: ${issues.length} problema(s)`);
    for (const i of issues.slice(0, 12)) console.log(`  ${i.kind} Δ${i.delta}  ${i.where}  ${i.items.join(" | ")}`);
  }
  await b.close();
  const n = Object.values(total).reduce((a, v) => a + v.length, 0);
  console.log(`\nTOTAL: ${n} problema(s) em ${PAGES.length} telas`);
})().catch((e) => { console.error(e); process.exit(1); });
