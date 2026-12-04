// Gera os 3 guias do Admin em PDF (inglês da Irlanda) a partir de shots/ e markers.json.
// Uso: node docs/admin-guide/build.mjs   (precisa de Playwright/Chromium e python3 com PIL)
import { mkdirSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";
import path from "node:path";
const require = createRequire(import.meta.url);
const { chromium } = require("playwright");

const here = import.meta.dirname;
const root = path.resolve(here, "../..");
const shots = path.join(here, "shots"), img = path.join(here, "out/img"), out = path.join(here, "out");
mkdirSync(img, { recursive: true });
const markers = JSON.parse(readFileSync(path.join(here, "markers.json"), "utf8"));
const screens = JSON.parse(readFileSync(path.join(here, "screens.json"), "utf8"));

// Imagens menores (JPEG) para os PDFs não ficarem enormes.
execFileSync("python3", ["-c", `
import glob, os
from PIL import Image
for f in glob.glob("${shots}/*.png"):
    o = "${img}/" + os.path.basename(f)[:-4] + ".jpg"
    im = Image.open(f).convert("RGB")
    w = 1800 if im.width > 1000 else 780
    if im.width > w: im = im.resize((w, int(im.height * w / im.width)), Image.LANCZOS)
    im.save(o, "JPEG", quality=84, optimize=True)
`]);

const b64 = (f) => readFileSync(f).toString("base64");
const font = (w) => `@font-face{font-family:Inter;font-weight:${w};src:url(data:font/woff2;base64,${b64(path.join(root, `node_modules/@fontsource/inter/files/inter-latin-${w}-normal.woff2`))}) format("woff2")}`;
const logo = "data:image/png;base64," + b64(path.join(root, "public/logo.png"));
const icon = "data:image/png;base64," + b64(path.join(root, "public/icon-192.png"));
const SITE = "ds-lodge.vercel.app";
const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

const CSS = `
${[400, 500, 600, 700].map(font).join("\n")}
@page { size: A4; margin: 14mm 14mm 16mm; }
* { box-sizing: border-box; }
html { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
body { font-family: Inter, sans-serif; color: #231a12; font-size: 10pt; line-height: 1.5; margin: 0; }
h1, h2, h3, p { margin: 0; }
.page { page-break-after: always; break-after: page; }
.page:last-child { page-break-after: auto; }
.cover { height: 262mm; display: flex; flex-direction: column; justify-content: center; }
.cover img.logo { width: 34mm; margin-bottom: 12mm; }
.cover .kicker { font-size: 10pt; letter-spacing: .08em; text-transform: uppercase; color: #8a3f08; font-weight: 600; }
.cover h1 { font-size: 31pt; line-height: 1.12; font-weight: 700; color: #231a12; margin: 3mm 0 4mm; }
.cover .lead { font-size: 13pt; color: #5b4a3b; max-width: 140mm; }
.cover .bar { width: 52mm; height: 2.4mm; background: linear-gradient(90deg, #c2570c, #e8a054); border-radius: 2mm; margin: 9mm 0; }
.cover .meta { font-size: 9.5pt; color: #6b5a4b; }
h2 { font-size: 17pt; font-weight: 700; color: #231a12; margin-bottom: 2mm; }
h2 .n { display: inline-flex; align-items: center; justify-content: center; width: 8mm; height: 8mm; border-radius: 50%; background: #c2570c; color: #fff; font-size: 11pt; margin-right: 3mm; vertical-align: 1px; }
h3 { font-size: 11.5pt; font-weight: 600; color: #8a3f08; margin: 5mm 0 1.5mm; }
.sub { color: #5b4a3b; margin-bottom: 4mm; }
.box { background: #fdf3e4; border-left: 3px solid #e8a054; padding: 3mm 4.5mm; border-radius: 0 2mm 2mm 0; margin: 4mm 0; }
.box b { color: #8a3f08; }
.grid2 { display: grid; grid-template-columns: 1fr 1fr; gap: 6mm; }
.card { border: 1px solid #e3d3c0; border-radius: 3mm; padding: 4mm 5mm; background: #fffdf9; }
.card h4 { margin: 0 0 1mm; font-size: 10.5pt; color: #8a3f08; }
ul.tick, ol.steps { margin: 0; padding-left: 5mm; }
ul.tick li, ol.steps li { margin: 1.2mm 0; }
.flow { display: flex; align-items: stretch; gap: 3mm; margin: 5mm 0; }
.flow .st { flex: 1; border: 1px solid #e3d3c0; border-radius: 3mm; padding: 3mm; background: #fffdf9; text-align: center; font-size: 9pt; }
.flow .st b { display: block; font-size: 10pt; color: #231a12; }
.flow .st i { font-style: normal; color: #8a3f08; font-size: 8pt; }
.flow .arrow { align-self: center; color: #c2570c; font-weight: 700; font-size: 14pt; }
table { width: 100%; border-collapse: collapse; font-size: 9.5pt; }
th { text-align: left; background: #f6e5d0; color: #6b3306; padding: 2mm 3mm; font-weight: 600; }
td { padding: 2.2mm 3mm; border-bottom: 1px solid #ecdfce; vertical-align: top; }
.legend { margin: 3mm 0 0; padding: 0; list-style: none; }
.legend li { display: flex; gap: 2.5mm; align-items: flex-start; margin: 1.3mm 0; font-size: 9.5pt; }
.pin { flex: none; width: 5.2mm; height: 5.2mm; border-radius: 50%; background: #c2570c; color: #fff; font-size: 8pt; font-weight: 700; display: inline-flex; align-items: center; justify-content: center; margin-top: .3mm; }
/* captura anotada */
.shot { position: relative; overflow: hidden; background: #fff; }
.shot img { position: absolute; display: block; }
.shot .m { position: absolute; transform: translate(-50%, -50%); width: 6.2mm; height: 6.2mm; border-radius: 50%; background: #c2570c; color: #fff; font-weight: 700; font-size: 9pt; display: flex; align-items: center; justify-content: center; box-shadow: 0 0 0 1.2mm rgba(255,255,255,.95), 0 1px 4px rgba(0,0,0,.35); }
.browser { border: 1px solid #cdbba6; border-radius: 3.2mm; overflow: hidden; background: #fff; box-shadow: 0 2mm 6mm rgba(60,30,0,.14); }
.browser .bar { background: #efe7de; height: 8mm; display: flex; align-items: center; gap: 1.6mm; padding: 0 3mm; }
.browser .dot { width: 2.3mm; height: 2.3mm; border-radius: 50%; background: #d4c4b2; }
.browser .url { flex: 1; margin-left: 3mm; background: #fff; border-radius: 2mm; padding: .8mm 3mm; font-size: 8pt; color: #5b4a3b; text-align: center; }
.phone { position: relative; width: var(--w, 56mm); border: 2.1mm solid #1d1b19; border-radius: 9mm; overflow: hidden; background: #1d1b19; box-shadow: 0 2mm 6mm rgba(60,30,0,.2); }
.phone .shot { border-radius: 6.8mm; }
.phone .island { position: absolute; z-index: 5; top: 1.6mm; left: 50%; transform: translateX(-50%); width: 15mm; height: 4.2mm; border-radius: 3mm; background: #1d1b19; }
.phones { display: flex; gap: 6mm; justify-content: center; align-items: flex-start; }
.phones .cap { text-align: center; font-size: 8.5pt; color: #5b4a3b; margin-top: 2mm; max-width: 56mm; }
.note { font-size: 8.5pt; color: #7a6a5a; }
.foot { margin-top: 3mm; font-size: 8pt; color: #8a7a6a; }
/* iOS desenhado */
.ios { background: #f2f2f7; color: #111; font-family: Inter, sans-serif; position: absolute; inset: 0; }
.safari { position: absolute; left: 0; right: 0; bottom: 0; height: 17%; background: rgba(246,246,248,.96); border-top: .2mm solid #cfcfd4; display: flex; flex-direction: column; justify-content: center; }
.safari .urlbar { margin: 0 4mm; background: #e3e3e8; border-radius: 2.4mm; text-align: center; font-size: 6.6pt; padding: 1mm; color: #333; }
.safari .tools { display: flex; justify-content: space-around; margin-top: 2mm; font-size: 12pt; color: #0a6cff; }
.sheet { position: absolute; left: 0; right: 0; bottom: 0; background: #f2f2f7; border-radius: 4mm 4mm 0 0; padding: 3mm; font-size: 7.4pt; }
.sheet .hd { display: flex; gap: 2mm; align-items: center; border-bottom: .2mm solid #d0d0d6; padding-bottom: 2mm; margin-bottom: 2mm; }
.sheet .hd img { width: 8mm; height: 8mm; border-radius: 2mm; }
.sheet .hd b { display: block; font-size: 7.6pt; } .sheet .hd span { color: #777; font-size: 6.6pt; }
.sheet .row { background: #fff; padding: 2.2mm 3mm; display: flex; justify-content: space-between; border-bottom: .2mm solid #e6e6ea; }
.sheet .row:first-of-type { border-radius: 2.4mm 2.4mm 0 0; } .sheet .row:last-child { border: 0; border-radius: 0 0 2.4mm 2.4mm; }
.sheet .row.hl { outline: .7mm solid #c2570c; outline-offset: -.7mm; font-weight: 600; position: relative; }
.dim { position: absolute; inset: 0; background: rgba(0,0,0,.38); }
.addcard { position: absolute; left: 4mm; right: 4mm; top: 22%; background: #fff; border-radius: 4mm; padding: 4mm; font-size: 7.6pt; }
.addcard .top { display: flex; justify-content: space-between; color: #0a6cff; font-weight: 600; margin-bottom: 3mm; } .addcard .top .title { color: #111; }
.addcard .nm { display: flex; gap: 3mm; align-items: center; border-top: .2mm solid #e6e6ea; padding-top: 3mm; }
.addcard .nm img { width: 13mm; height: 13mm; border-radius: 3mm; }
.addcard .nm .f { flex: 1; border-bottom: .2mm solid #ccc; padding-bottom: 1mm; font-size: 9pt; font-weight: 600; }
.addcard .u { margin-top: 3mm; color: #777; font-size: 6.8pt; }
.homegrid { position: absolute; inset: 14% 5mm 18%; display: grid; grid-template-columns: repeat(4, 1fr); gap: 4mm 2mm; align-content: start; }
.homegrid .ic { text-align: center; font-size: 5.6pt; color: #fff; }
.homegrid .ic i { display: block; aspect-ratio: 1; border-radius: 22%; background: rgba(255,255,255,.28); margin-bottom: 1mm; }
.homegrid .ic img { width: 100%; border-radius: 22%; display: block; margin-bottom: 1mm; box-shadow: 0 0 0 .8mm #c2570c; }
.wall { background: linear-gradient(160deg, #3b5b86, #8c5a7a 55%, #d69a6b); }
.dock { position: absolute; left: 4mm; right: 4mm; bottom: 4mm; height: 14mm; border-radius: 6mm; background: rgba(255,255,255,.28); }
/* manual 3 */
.screen { break-inside: avoid; margin-bottom: 5mm; }
.screen h2 { font-size: 14pt; margin-bottom: 1mm; }
.screen .what { margin-bottom: 2.5mm; }
.screen .cols { display: grid; grid-template-columns: 1fr; gap: 0; }
.menu { columns: 2; column-gap: 8mm; }
.menu .g { break-inside: avoid; margin-bottom: 4mm; }
.menu .g b { color: #8a3f08; display: block; margin-bottom: 1mm; }
.menu .g div { padding: .6mm 0; border-bottom: 1px dotted #d8c8b6; font-size: 9.5pt; }
`;

// ---------- peças ----------
// Captura com indicadores. crop = {x0,y0,x1,y1} em frações da imagem original.
function annotated(name, { crop = { x0: 0, y0: 0, x1: 1, y1: 1 }, ratio, widthMm } = {}) {
  const f = `${img}/${name}.jpg`;
  if (!existsSync(f)) throw new Error("falta " + name);
  const isPhone = name.startsWith("login-ph") || name.startsWith("m-");
  const natural = isPhone ? 390 / 844 : 1440 / 900;
  const cw = crop.x1 - crop.x0, ch = crop.y1 - crop.y0;
  const r = ratio ?? (natural * cw) / ch;
  const mk = (markers[name] ?? []).map((m) => {
    const px = m.x + Math.min(m.w, 100) * 0, py = m.y;
    let x = isPhone ? m.x + 3 : Math.max(m.x - 1.2, m.x * 0.9);
    if (!isPhone && m.w > 8) x = m.x + 1.2;
    const nx = ((x - crop.x0 * 100) / (cw * 100)) * 100, ny = ((py - crop.y0 * 100) / (ch * 100)) * 100;
    if (nx < -2 || nx > 102 || ny < -2 || ny > 102) return "";
    return `<span class="m" style="left:${Math.min(Math.max(nx, 3), 97).toFixed(2)}%;top:${ny.toFixed(2)}%">${m.n}</span>`;
  }).join("");
  const imgStyle = `width:${(100 / cw).toFixed(3)}%;left:${(-(crop.x0 / cw) * 100).toFixed(3)}%;top:${(-(crop.y0 / ch) * 100).toFixed(3)}%`;
  return `<div class="shot" style="aspect-ratio:${r.toFixed(4)}${widthMm ? `;width:${widthMm}mm` : ""}"><img src="file://${f}" style="${imgStyle}">${mk}</div>`;
}
const browser = (inner) => `<div class="browser"><div class="bar"><i class="dot"></i><i class="dot"></i><i class="dot"></i><span class="url">${SITE}</span></div>${inner}</div>`;
const phone = (inner, w = 56) => `<div class="phone" style="--w:${w}mm"><span class="island"></span>${inner}</div>`;
const legend = (name) => `<ul class="legend">${(markers[name] ?? []).map((m) => `<li><span class="pin">${m.n}</span><span>${esc(m.label)}</span></li>`).join("")}</ul>`;
const doc = (title, body) => `<!doctype html><html lang="en-IE"><head><meta charset="utf-8"><title>${esc(title)}</title><style>${CSS}</style></head><body>${body}</body></html>`;
const cover = (n, title, lead) => `<section class="page cover"><img class="logo" src="${logo}"><div class="kicker">Admin guide ${n} of 3</div><h1>${esc(title)}</h1><p class="lead">${esc(lead)}</p><div class="bar"></div><p class="meta">47/48 Amiens &amp; Connolly Lodge<br>${SITE}<br>Screenshots use fictional demo data.</p></section>`;
const PCCROP = { x0: 0.24, y0: 0.12, x1: 0.76, y1: 0.88 };

// ---------- Guia 1: computador ----------
function guideComputer() {
  const step = (n, title, text, name, extra = "") => `<section class="page">
    <h2><span class="n">${n}</span>${esc(title)}</h2><p class="sub">${text}</p>
    <div style="width:118mm;margin:0 auto">${browser(annotated(name, { crop: PCCROP }))}</div>
    ${legend(name)}${extra}</section>`;
  return doc("Signing in on a computer", [
    cover(1, "Signing in on a computer", "How to sign in to the Lodge system from a PC or Mac, in four short steps."),
    `<section class="page"><h2>Before you start</h2><p class="sub">Have these three things ready.</p>
      <div class="grid2">
        <div class="card"><h4>1. The address</h4><p><b>https://${SITE}</b><br>Works in Chrome, Edge, Firefox and Safari.</p></div>
        <div class="card"><h4>2. Your login</h4><p>Your email address and the <b>first password</b> you were given in person.</p></div>
        <div class="card"><h4>3. Your email inbox</h4><p>The system emails you a 6-digit code every time you sign in. Open your inbox on your phone or another tab.</p></div>
        <div class="card"><h4>4. A private device</h4><p>Admin accounts see both houses. Do not sign in on a shared computer you do not control.</p></div>
      </div>
      <h3>The route in one line</h3>
      <div class="flow">
        <div class="st"><i>Step 1</i><b>Sign in</b>email + password</div><span class="arrow">›</span>
        <div class="st"><i>Step 2 · first time only</i><b>Choose a password</b>your own</div><span class="arrow">›</span>
        <div class="st"><i>Step 3</i><b>Email code</b>6 digits</div><span class="arrow">›</span>
        <div class="st"><i>Step 4</i><b>Home</b>you are in</div>
      </div>
      <div class="box"><b>Next time:</b> only steps 1, 3 and 4. Step 2 happens once.</div></section>`,
    step(1, "Sign in", `Open <b>https://${SITE}</b>. Type your email and the first password, then press <b>Sign in</b>.`, "login-pc-1",
      `<div class="box"><b>Tip:</b> the login page is the same for house accounts and Admin accounts. Your account decides what you see.</div>`),
    step(2, "Choose your own password (first time only)", "The first password is only for your first visit. The system asks you to replace it right away.", "login-pc-2",
      `<div class="box"><b>Rules:</b> at least 10 characters, with letters and numbers. Use a password you do not use anywhere else. Do not share it.</div>`),
    step(3, "Ask for the email code", "Admin accounts use two-step verification. Press <b>Send code</b>. The code goes to the email address of your account.", "login-pc-3",
      `<div class="box"><b>The email</b> comes from <b>admin.dslodge@gmail.com</b> with the subject <b>Your sign-in code</b>. If you cannot see it, check the spam folder and mark it <b>Not spam</b> the first time.</div>`),
    step(4, "Type the code", "Type the 6 digits from the email and press <b>Verify</b>. The code is valid for 10 minutes and works once.", "login-pc-4",
      `<div class="box"><b>No email yet?</b> Wait for the countdown, then press <b>Send a new code</b>. Only the newest code works.</div>`),
    `<section class="page"><h2>You are in</h2><p class="sub">This is the Home screen. The menu is on the left, the house switch is at the top.</p>
      <div style="width:150mm;margin:0 auto">${browser(annotated("app-home"))}</div>${legend("app-home")}
      <h3>Signing out</h3><p>Press <b>Sign out</b> at the top right when you leave a shared or public computer. To end every other session, go to <b>Settings → My account → Sign out of other devices</b>.</p></section>`,
    `<section class="page"><h2>If something goes wrong</h2><p class="sub">Most problems have a quick fix.</p>
      <table><tr><th style="width:42%">What you see</th><th>What to do</th></tr>
      <tr><td>The email with the code does not arrive</td><td>Wait one minute and check spam. Then press <b>Send a new code</b>. Make sure you are using the email address of your Admin account.</td></tr>
      <tr><td>“Code not accepted”</td><td>Check the 6 digits, or press <b>Send a new code</b> and use only the newest email. Codes expire after 10 minutes.</td></tr>
      <tr><td>“Too many codes. Wait a few minutes.”</td><td>Too many codes were requested. Wait about 15 minutes and try again.</td></tr>
      <tr><td>“Too many attempts. Wait a few minutes and try again.”</td><td>Wrong password too many times. Wait a few minutes before the next try.</td></tr>
      <tr><td>You forgot your password</td><td>Ask another Admin to open <b>People</b> and press <b>Reset password</b> for you. You will get a new first password and choose your own again (step 2).</td></tr>
      <tr><td>The page looks old or stuck</td><td>Reload with Ctrl+Shift+R (Windows) or Cmd+Shift+R (Mac).</td></tr></table>
      <div class="box"><b>Security:</b> never send your password or a sign-in code to anyone. The Lodge system will never ask you for them by email or message.</div></section>`,
  ].join(""));
}

// ---------- Guia 2: iPhone ----------
const SAFARI_TOOLS = `<div class="tools"><span>‹</span><span>›</span><span style="outline:.7mm solid #c2570c;outline-offset:1mm;border-radius:1mm">⬆︎</span><span>📖</span><span>⧉</span></div>`;
function guidePhone() {
  const ph = (inner, cap) => `<div>${inner}<div class="cap">${cap}</div></div>`;
  const bg = (n) => `<div class="shot" style="aspect-ratio:${(390 / 844).toFixed(4)}"><img src="file://${img}/${n}.jpg" style="width:100%;left:0;top:0"></div>`;
  const pin = (n, style) => `<span class="m" style="${style}">${n}</span>`;
  const mockShare = `<div style="position:relative">${bg("login-ph-1")}<div class="ios" style="background:none"><div class="safari"><div class="urlbar">${SITE}</div>${SAFARI_TOOLS}</div>${pin(1, "left:50%;top:92%")}</div></div>`;
  const mockSheet = `<div style="position:relative">${bg("login-ph-1")}<div class="ios" style="background:none"><div class="dim"></div><div class="sheet"><div class="hd"><img src="${icon}"><div><b>Lodges Admin</b><span>${SITE}</span></div></div>
      <div class="row"><span>Copy</span><span>⧉</span></div><div class="row"><span>Add to Bookmarks</span><span>📖</span></div><div class="row hl"><span>Add to Home Screen</span><span>＋</span></div><div class="row"><span>Find on Page</span><span>🔍</span></div></div>${pin(2, "left:86%;top:73%")}</div></div>`;
  const mockAdd = `<div style="position:relative">${bg("login-ph-1")}<div class="ios" style="background:none"><div class="dim"></div><div class="addcard"><div class="top"><span>Cancel</span><span class="title">Add to Home Screen</span><span style="outline:.7mm solid #c2570c;outline-offset:1mm;border-radius:1mm">Add</span></div>
      <div class="nm"><img src="${icon}"><div class="f">Lodges Admin</div></div><div class="u">${SITE}<br>An icon will be added to your Home Screen so you can quickly access this website.</div></div>${pin(3, "left:88%;top:25%")}</div></div>`;
  const mockHome = `<div class="wall" style="aspect-ratio:${(390 / 844).toFixed(4)};position:relative"><div class="homegrid">
      ${["Mail", "Maps", "Notes", "Photos", "Clock", "Weather", "Files", "Camera"].map((n) => `<div class="ic"><i></i>${n}</div>`).join("")}
      <div class="ic"><img src="${icon}">Lodges Admin</div></div><div class="dock"></div>${pin(4, "left:20%;top:41%")}</div>`;
  const step = (n, title, text, inner, extra = "") => `<section class="page"><h2><span class="n">${n}</span>${esc(title)}</h2><p class="sub">${text}</p>${inner}${extra}</section>`;
  return doc("iPhone sign-in and app install", [
    cover(2, "iPhone: sign in and install the app", "How to sign in on your iPhone, put the app on your Home Screen and turn on alerts."),
    `<section class="page"><h2>Before you start</h2><p class="sub">The app is the same website, saved as an icon on your Home Screen. It opens full screen and can send you alerts.</p>
      <div class="grid2"><div class="card"><h4>Use Safari</h4><p>On iPhone, only <b>Safari</b> can add the app to the Home Screen.</p></div>
      <div class="card"><h4>iOS 16.4 or newer</h4><p>Older iPhones cannot receive alerts. Check in <b>Settings → General → Software Update</b>.</p></div>
      <div class="card"><h4>Your login</h4><p>Email and first password, given in person. Your email inbox must be open on the phone for the code.</p></div>
      <div class="card"><h4>Five minutes</h4><p>You only do this once per phone.</p></div></div>
      <h3>The route in one line</h3>
      <div class="flow"><div class="st"><i>Steps 1–3</i><b>Sign in</b>in Safari</div><span class="arrow">›</span><div class="st"><i>Step 4</i><b>Install</b>Add to Home Screen</div><span class="arrow">›</span><div class="st"><i>Step 5</i><b>Open the app</b>from its icon</div><span class="arrow">›</span><div class="st"><i>Step 6</i><b>Alerts</b>turn on</div></div>
      <div class="box"><b>Good to know:</b> the installed app keeps its own sign-in. The first time you open it, you may be asked to sign in once more, with a new email code.</div></section>`,
    step(1, "Sign in (Safari)", `Open Safari and go to <b>https://${SITE}</b>. Type your email and the first password, then tap <b>Sign in</b>.`, `<div class="phones">${ph(phone(annotated("login-ph-1")), "Sign in")}${ph(phone(annotated("login-ph-2")), "Choose your own password (first time only)")}</div>${legend("login-ph-1")}<p class="note">Rules for the new password: at least 10 characters, with letters and numbers.</p>`),
    step(2, "Ask for the code and type it", "Tap <b>Send code</b>. Open your email app, find <b>Your sign-in code</b> from admin.dslodge@gmail.com, and type the 6 digits.", `<div class="phones">${ph(phone(annotated("login-ph-3")), "Tap Send code")}${ph(phone(annotated("login-ph-4")), "Type the 6 digits, then Verify")}</div>${legend("login-ph-4")}<div class="box"><b>Tip:</b> the code is valid for 10 minutes. Check spam if it does not arrive. Mark it <b>Not spam</b> the first time.</div>`),
    step(3, "You are in", "This is the Home screen on a phone. The bottom bar has five buttons.", `<div class="phones">${ph(phone(annotated("m-home")), "Home")}${ph(phone(annotated("m-notifications")), "Alerts")}</div>${legend("m-home")}${legend("m-notifications").replace("<ul class=\"legend\">", "<ul class=\"legend\" style=\"margin-top:0\">")}`),
    step(4, "Install the app on your Home Screen", "In Safari, with the site open and signed in. Four taps:", `<div class="phones">${ph(phone(mockShare, 40), "① Tap the Share button")}${ph(phone(mockSheet, 40), "② Tap Add to Home Screen")}${ph(phone(mockAdd, 40), "③ Tap Add")}${ph(phone(mockHome, 40), "④ The icon “Lodges Admin” is on your Home Screen")}</div>`,
      `<div class="box" style="margin-top:6mm"><b>Cannot see “Add to Home Screen”?</b> Scroll down inside the Share sheet, or check that you are in Safari (not Chrome or another app).<br><span class="note">These four pictures are drawings of what iPhone shows. The exact look depends on your iOS version.</span></div>`),
    step(5, "Open the app from its icon", "Close Safari and tap the <b>Lodges Admin</b> icon. The app opens full screen, without the browser bars.", `<div class="grid2"><div class="card"><h4>First time in the app</h4><p>Sign in again if asked: email, password, then the email code. The installed app has its own sign-in, separate from Safari.</p></div><div class="card"><h4>Next times</h4><p>Just tap the icon. You stay signed in on the phone until you sign out.</p></div></div><div class="phones" style="margin-top:6mm">${ph(phone(annotated("m-more")), "More opens every other screen")}${ph(phone(annotated("m-handover")), "Handover")}</div>${legend("m-more")}`),
    step(6, "Turn on alerts", "Alerts tell you about warnings, maintenance and fridge readings out of range. Open the app from the icon, then: <b>More → Settings → Notifications → Turn on notifications</b>, and tap <b>Allow</b> when iPhone asks.", `<div class="phones">${ph(phone(annotated("m-settings-notif")), "Settings → Notifications")}</div>${legend("m-settings-notif")}<div class="box"><b>Blocked?</b> On the iPhone go to <b>Settings → Notifications → Lodges Admin</b> and switch on <b>Allow Notifications</b>. Then try again.<br><b>Alerts only work in the installed app</b>, not in the Safari tab.</div>`),
    `<section class="page"><h2>If something goes wrong</h2><table><tr><th style="width:42%">What you see</th><th>What to do</th></tr>
      <tr><td>No “Add to Home Screen” in the Share sheet</td><td>Open the site in <b>Safari</b> and try again. Scroll down in the sheet.</td></tr>
      <tr><td>The email code does not arrive</td><td>Wait one minute, check spam, then tap <b>Send a new code</b>. Use only the newest email.</td></tr>
      <tr><td>Settings says notifications are not available</td><td>Open the app from the <b>Home Screen icon</b>, not from Safari. Update iOS to 16.4 or newer.</td></tr>
      <tr><td>Notifications blocked</td><td>iPhone <b>Settings → Notifications → Lodges Admin → Allow Notifications</b>.</td></tr>
      <tr><td>The app asks you to sign in again</td><td>Normal for a new install. Use your email, password and the new code.</td></tr>
      <tr><td>You lost your phone</td><td>Tell another Admin. They can reset your password in <b>People</b>. You can also sign out every other device in <b>Settings → My account</b>.</td></tr></table>
      <div class="box"><b>Security:</b> never share your password or a sign-in code. Lock your phone with a passcode or Face ID.</div></section>`,
  ].join(""));
}

// ---------- Guia 3: telas ----------
const WHAT = {
  home: ["Home", "The day at a glance: operational day and shift, Notice Board, who is on duty, and a card per house with beds, Seen, Check-Ins, Welfare Checks, absences and open maintenance. Use the period buttons (7d to 90d) for the charts."],
  tasks: ["Daily Tasks", "The checklist for the shift. Each task is signed when done. Add one-off tasks (Extra task) or repeating ones (Recurring task)."],
  notifications: ["Notifications", "Your alerts: warnings, maintenance, fridge readings out of range and more. Marking as read does not resolve the item."],
  residents: ["Residents", "Everyone living in the house, and former residents. Search by name, room or PASS ID, open a profile, or admit a new resident."],
  sheet: ["Check-In List", "The three checks of the day: 12:00, 18:00 and 22:00. Mark each resident Seen, Not seen or Absence, then print the sheet."],
  seen: ["Seen", "The Day and Night “Seen” check. Shows who has been seen this shift and who is still missing."],
  absences: ["Absences", "Residents who are away (hospital, family). The bed stays protected and no No Show is raised. Confirm the return when they are back."],
  "no-shows": ["No Shows", "Residents with no Seen, Check-In or Dinner on the operational day and no reported absence. Review the list and confirm."],
  warnings: ["Warnings", "Warnings and Final Warnings, per house. Search, filter and open the resident. Warnings never expire or block anything."],
  beds: ["Bed map", "Every room and bed: who is in it, free beds and cancelled beds. Switch house at the top."],
  continuity: ["Continuity sheet", "Printable occupancy and fire roll call, saved on the device every hour so it works without internet. Print it and keep it at the desk."],
  handover: ["Handover", "The official log. Welfare Checks every 2 hours, open and close shifts, write entries with tags and @mentions, and raise a Maintenance Request or Warning from here."],
  maintenance: ["Maintenance", "Repair requests with priority and deadline. Filter Open or Resolved. Overdue requests are flagged."],
  fridge: ["Fridge temperature", "One reading per fridge, with the acceptable range. A reading out of range alerts the Managers. Mistakes are fixed with Correct."],
  deliveries: ["Food Delivery", "Record each delivery: product, supplier, batch, best before and temperature. Tesco items wait to be linked to their order."],
  dinner: ["Dinner", "Who received dinner on the day. Tap Received next to each resident. Close the leftovers after 22:00."],
  laundry: ["Laundry", "The washers and dryers of the house. Start a machine to book it for the resident."],
  linen: ["Linen", "The weekly linen change per bed: towel, sheet, pillowcase and blanket. Tick what was handed over, print the sheet, then close the week."],
  rota: ["Roster", "The weekly shift plan for the team, per house. A message warns when a shift is below minimum cover. Publish the week when it is ready."],
  purchases: ["Purchases", "Tesco orders for both houses: the current order and the standard list."],
  hours: ["Hours", "Planned hours from the Roster against hours worked, per person. Open the work log, add hours by hand and export to CSV."],
  vacations: ["Holidays", "The annual calendar of holidays: under review, approved and locked dates. Click a day to see who is off."],
  reports: ["Reports", "Numbers by period and house: occupancy, presence and conduct, maintenance, services, hours and purchases. Each number opens the records behind it. Print any report."],
  users: ["People", "The team and the sign-in accounts. Create a user, edit, deactivate, and reset a password (Admin accounts)."],
  audit: ["Audit", "Every change in the system: when, who, what, and before → after. Search, filter by module, open Details or History, export to CSV."],
  settings: ["Settings", "Your account (name, password, theme), notifications, handover tags, system rules and registers such as rooms, fridges and suppliers."],
  "settings-notif": ["Settings · Notifications", "Choose the alerts you receive and turn notifications on for this device. Only you are affected."],
};
const GROUPS = [
  ["Overview", ["Home", "Daily Tasks", "Notifications"]],
  ["Residents & Presence", ["Residents", "Check-In List", "Seen", "Absences", "No Shows", "Warnings", "Bed map", "Continuity"]],
  ["Occurrences", ["Handover", "Maintenance"]],
  ["Services", ["Fridge", "Food Delivery", "Dinner", "Laundry", "Linen"]],
  ["Team & Management", ["Roster", "Purchases", "Hours", "Holidays", "Reports", "People", "Audit", "Settings"]],
];
function guideScreens() {
  const order = ["home", "tasks", "notifications", "residents", "sheet", "seen", "absences", "no-shows", "warnings", "beds", "continuity", "handover", "maintenance", "fridge", "deliveries", "dinner", "laundry", "linen", "rota", "purchases", "hours", "vacations", "reports", "users", "audit", "settings"];
  const blocks = order.map((slug) => {
    const [title, what] = WHAT[slug];
    return `<div class="screen"><h2>${esc(title)}</h2><p class="what">${esc(what)}</p>
      <div style="width:112mm">${browser(annotated("app-" + slug))}</div>${legend("app-" + slug)}</div>`;
  });
  // 2 telas por folha
  const pages = [];
  for (let i = 0; i < blocks.length; i += 2) pages.push(`<section class="page">${blocks[i]}${blocks[i + 1] ?? ""}</section>`);
  return doc("Screen guide", [
    cover(3, "What each screen does", "A quick tour of every screen in the Admin menu: what it is for and what to press."),
    `<section class="page"><h2>How to read this guide</h2><p class="sub">Each screen has a picture with <span class="pin" style="display:inline-flex;vertical-align:middle">1</span> numbered markers. The list under the picture says what each marker points to.</p>
      <div class="box"><b>Both houses.</b> Admin accounts see Amiens and Connolly. The <b>house switch</b> at the top (Amiens | Connolly) changes the house on every screen. The colour of the screen also changes with the house.</div>
      <h3>The menu</h3><div class="menu">${GROUPS.map(([g, items]) => `<div class="g"><b>${esc(g)}</b>${items.map((i) => `<div>${esc(i)}</div>`).join("")}</div>`).join("")}</div>
      <h3>Good to know</h3><ul class="tick"><li>The number next to a menu group is how many items need attention.</li><li><b>Operational day:</b> the day runs from 07:00 to 07:00. A night shift belongs to the day it started on.</li><li>Records can be corrected or voided, never silently deleted. The <b>Audit</b> screen keeps the history.</li><li>On a phone the menu is the bottom bar and <b>More</b>. See guide 2.</li></ul>
      <p class="foot">Screenshots use fictional demo data.</p></section>`,
    ...pages,
    `<section class="page"><h2>On a phone</h2><p class="sub">Same screens, same names. The bottom bar replaces the left menu.</p>
      <div class="phones">${[["m-home", "Home"], ["m-notifications", "Alerts"], ["m-handover", "Handover"]].map(([n, c]) => `<div>${phone(annotated(n), 50)}<div class="cap">${c}</div></div>`).join("")}</div>
      <div class="box" style="margin-top:6mm"><b>Home · Alerts · Presence · Handover · More.</b> <b>Presence</b> opens the resident screens. <b>More</b> opens everything else, the theme switch and Sign out.</div></section>`,
  ].join(""));
}

// ---------- gerar ----------
mkdirSync(out, { recursive: true });
const files = [["01-Signing-in-on-a-computer", guideComputer()], ["02-iPhone-sign-in-and-app-install", guidePhone()], ["03-What-each-screen-does", guideScreens()]];
const browserInst = await chromium.launch();
for (const [name, html] of files) {
  writeFileSync(path.join(out, name + ".html"), html);
  const p = await browserInst.newPage();
  await p.goto("file://" + path.join(out, name + ".html"));
  await p.waitForTimeout(800);
  await p.pdf({ path: path.join(out, name + ".pdf"), format: "A4", printBackground: true, preferCSSPageSize: true, displayHeaderFooter: true, headerTemplate: "<span></span>", footerTemplate: `<div style="font:8px Inter,Arial;color:#8a7a6a;width:100%;text-align:center">47/48 Amiens &amp; Connolly Lodge · Admin guide · page <span class="pageNumber"></span> of <span class="totalPages"></span></div>`, margin: { top: "14mm", bottom: "16mm", left: "14mm", right: "14mm" } });
  await p.close();
  console.log("ok", name);
}
await browserInst.close();
