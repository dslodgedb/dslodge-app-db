// Capturas do guia do Admin (dados FICTÍCIOS, app local). Gera PNGs em shots/ e markers.json com a posição dos indicadores.
// Uso: node docs/admin-guide/shoot.cjs <grupo>   (grupos: login, app, mobile)
const { chromium } = require("playwright");
const fs = require("fs");
const { execSync } = require("child_process");
const BASE = "http://localhost:4173";
const OUT = __dirname + "/shots";
const MK = __dirname + "/markers.json";
const PW = "Demo-2026-local";
const ADMIN = "sean.murphy@demo.ds-lodge.test";
const group = process.argv[2];
fs.mkdirSync(OUT, { recursive: true });
const markers = fs.existsSync(MK) ? JSON.parse(fs.readFileSync(MK, "utf8")) : {};
const psql = (q) => execSync(`psql -h localhost -p 54322 -U postgres -d dslodge_demo -qAtc "${q}"`);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const DESKTOP = { width: 1440, height: 900 };
const PHONE = { width: 390, height: 844 };

async function ctxFor(browser, vp, mobile) {
  const ctx = await browser.newContext({ viewport: vp, deviceScaleFactor: mobile ? 3 : 1.5, locale: "en-IE", timezoneId: "Europe/Dublin", ...(mobile ? { isMobile: true, hasTouch: true } : {}) });
  const p = await ctx.newPage();
  await p.addInitScript(() => { try { localStorage.setItem("ui.theme", "light"); } catch {} });
  return p;
}
// Posição (em %) do canto esquerdo e do meio da altura de cada elemento marcado, relativa à imagem.
async function snap(p, name, marks = [], o = {}) {
  await sleep(o.wait ?? 1800);
  const vp = p.viewportSize();
  const out = [];
  let n = 1;
  for (const [label, loc] of marks) {
    try {
      const l = typeof loc === "function" ? loc(p) : p.locator(loc);
      const el = l.first();
      await el.waitFor({ timeout: 3000 });
      const b = await el.boundingBox();
      if (b) out.push({ n: n++, label, x: +((b.x / vp.width) * 100).toFixed(2), y: +(((b.y + b.height / 2) / vp.height) * 100).toFixed(2), w: +((b.width / vp.width) * 100).toFixed(2) });
    } catch (e) { console.log("  sem marcador:", name, label); }
  }
  markers[name] = out;
  await p.screenshot({ path: `${OUT}/${name}.png`, fullPage: false });
  fs.writeFileSync(MK, JSON.stringify(markers, null, 1));
  console.log("ok", name, out.length + " marcadores");
}
async function login(p, email) {
  p.on("pageerror", (e) => console.log("pageerror", String(e).slice(0, 120)));
  await p.goto(BASE);
  await p.getByLabel("Email").fill(email);
  await p.getByLabel("Password").fill(PW);
  await p.getByRole("button", { name: "Sign in" }).click();
}

(async () => {
  const browser = await chromium.launch();
  if (group === "login") {
    for (const [tag, vp, mobile] of [["pc", DESKTOP, false], ["ph", PHONE, true]]) {
      // 1) entrada e troca da primeira senha (valores de exemplo, nada real)
      psql(`update staff set must_change_password=true where email='${ADMIN}'`);
      let p = await ctxFor(browser, vp, mobile);
      await p.goto(BASE);
      await p.getByLabel("Email").waitFor();
      await p.getByLabel("Email").fill("your.name@example.com");
      await p.getByLabel("Password").fill("first-password-here");
      await snap(p, `login-${tag}-1`, [["Your email", (q) => q.getByLabel("Email")], ["The first password you were given", (q) => q.getByLabel("Password")], ["Sign in", (q) => q.getByRole("button", { name: "Sign in" })]], { wait: 600 });
      await p.getByLabel("Email").fill(ADMIN);
      await p.getByLabel("Password").fill(PW);
      await p.getByRole("button", { name: "Sign in" }).click();
      await p.getByLabel("New password", { exact: true }).waitFor({ timeout: 15000 });
      await p.getByLabel("New password", { exact: true }).fill("My-New-Pass-2026");
      await p.getByLabel("Repeat the new password").fill("My-New-Pass-2026");
      await snap(p, `login-${tag}-2`, [["Choose your own password (10+ characters, letters and numbers)", (q) => q.getByLabel("New password", { exact: true })], ["Type it again", (q) => q.getByLabel("Repeat the new password")], ["Save", (q) => q.locator("form button.primary, form button[type=submit]")]], { wait: 600 });
      await p.context().close();
      // 2) código por e-mail
      psql(`update staff set must_change_password=false where email='${ADMIN}'`);
      p = await ctxFor(browser, vp, mobile);
      await p.route("**/auth/v1/otp**", (r) => r.fulfill({ status: 200, contentType: "application/json", body: "{}" }));
      await login(p, ADMIN);
      await p.getByRole("button", { name: /Send code/ }).waitFor({ timeout: 15000 });
      await snap(p, `login-${tag}-3`, [["Send code", (q) => q.getByRole("button", { name: /Send code/ })]], { wait: 600 });
      await p.getByRole("button", { name: /Send code/ }).click();
      await p.getByLabel("Code", { exact: true }).waitFor({ timeout: 8000 });
      await p.getByLabel("Code", { exact: true }).fill("482915");
      await snap(p, `login-${tag}-4`, [["Type the 6-digit code from the email", (q) => q.getByLabel("Code", { exact: true })], ["Verify", (q) => q.getByRole("button", { name: /Verify/ })], ["No email? Send a new code", (q) => q.getByRole("button", { name: /new code/ })]], { wait: 600 });
      await p.context().close();
    }
  }

  if (group === "app" || group === "mobile") {
    const mobile = group === "mobile";
    const screens = JSON.parse(fs.readFileSync(__dirname + "/screens.json", "utf8")).filter((x) => !process.argv[3] || new RegExp(process.argv[3]).test(x.slug));
    const p = await ctxFor(browser, mobile ? PHONE : DESKTOP, mobile);
    await login(p, ADMIN);
    await p.locator(".content").waitFor({ timeout: 30000 });
    const dismiss = async () => {
      for (let i = 0; i < 8; i++) {
        const r = p.getByRole("button", { name: /Remind me in 24 h/ }), l = p.getByRole("button", { name: /^Later$/ });
        if (await l.count()) { await l.first().click({ timeout: 1500 }).catch(() => l.first().evaluate((e) => e.click()).catch(() => {})); await sleep(600); continue; }
        if (await r.count()) { await r.first().click({ timeout: 1500 }).catch(() => {}); await sleep(500); continue; }
        break;
      }
    };
    const resolve = (q, spec) => {
      if (spec.startsWith("css:")) return q.locator(spec.slice(4));
      if (spec.startsWith("text:")) return q.getByText(spec.slice(5), { exact: false });
      if (spec.startsWith("btn:")) return q.getByRole("button", { name: new RegExp(spec.slice(4)) });
      if (spec.startsWith("link:")) return q.getByRole("link", { name: new RegExp(spec.slice(5)) });
      return q.locator(spec);
    };
    for (const s of screens) {
      try {
        if (s.slug === "settings-notif") await p.addInitScript(() => {
          try { Object.defineProperty(Notification, "permission", { get: () => "default" }); } catch {}
          window.PushManager = window.PushManager || function () {};
          if (navigator.serviceWorker) navigator.serviceWorker.getRegistration = async () => undefined;
        });
        await p.goto(BASE + s.path);
        await sleep(mobile ? 4500 : 2500); await dismiss();
        await p.locator(".house-toggle").getByText("Amiens", { exact: false }).first().click({ timeout: 1500 }).catch(() => {});
        await sleep(1200); await dismiss();
        await dismiss(); await sleep(3000); await dismiss(); await p.evaluate(() => { window.scrollTo(0, 0); document.querySelector(".content")?.scrollTo?.(0, 0); }); await sleep(500);
        for (const a of s.act ?? []) { await resolve(p, a).first().click({ timeout: 3000 }).catch(() => {}); await sleep(700); await dismiss(); }
        const marks = (mobile ? s.mobileMarks ?? [] : s.marks ?? []).map(([label, spec]) => [label, (q) => resolve(q, spec)]);
        await snap(p, `${mobile ? "m" : "app"}-${s.slug}`, marks, { wait: 400 });
      } catch (e) { console.log("FALHOU", s.slug, String(e).split("\n")[0].slice(0, 140)); }
    }
  }
  await browser.close();
})();
