// Gera o Manual completo em português (PDF + HTML) a partir de conteudo-pt.mjs, diagramas.mjs e dos prints em docs/manual/shots-pt.
// Uso: node docs/manual/build-manual-pt.mjs   (precisa de Playwright/Chromium e python3 com PIL)
import { mkdirSync, writeFileSync, readFileSync, existsSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";
import path from "node:path";
import { PARTS, WHO, INTRO, SECTIONS, ROTINAS, FAQ, GLOSSARIO, PROBLEMAS } from "./conteudo-pt.mjs";
import { D, svg, box, arrow, label } from "./diagramas.mjs";
const require = createRequire(import.meta.url);
const { chromium } = require("playwright");

const root = path.resolve(import.meta.dirname, "../..");
const shots = path.join(root, "docs/manual/shots-pt"), web = path.join(root, "docs/manual/web-pt");
mkdirSync(web, { recursive: true });
execFileSync("python3", ["-c", `
import glob, os
from PIL import Image
for f in glob.glob("${shots}/*.png"):
    out = "${web}/" + os.path.basename(f)[:-4] + ".jpg"
    if os.path.exists(out) and os.path.getmtime(out) >= os.path.getmtime(f): continue
    im = Image.open(f).convert("RGB")
    w = 1400 if im.width > 1000 else im.width
    im = im.resize((w, int(im.height * w / im.width)), Image.LANCZOS)
    im.save(out, "JPEG", quality=80, optimize=True)
`]);

const logo = "data:image/png;base64," + readFileSync(path.join(root, "public/logo.png")).toString("base64");
const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const img = (n) => (existsSync(`${web}/${n}.jpg`) ? `<figure><img class="shot" src="file://${web}/${n}.jpg"></figure>` : (console.warn("sem print:", n), ""));
const anchor = (id) => `s-${id}`;

const CSS = `
@page { size: A4; margin: 16mm 14mm 18mm; }
* { box-sizing: border-box; }
body { font-family: Inter, "DejaVu Sans", sans-serif; color: #231a12; font-size: 10.3pt; line-height: 1.5; margin: 0; }
h1,h2,h3,h4 { margin: 0; line-height: 1.2; }
a { color: inherit; text-decoration: none; }
.cover { height: 252mm; display: flex; flex-direction: column; justify-content: center; align-items: flex-start; page-break-after: always; }
.cover img.logo { width: 38mm; margin-bottom: 14mm; }
.cover h1 { font-size: 36pt; font-weight: 600; color: #a64b0a; }
.cover h2 { font-size: 16pt; font-weight: 500; margin-top: 4mm; }
.cover p { font-size: 12pt; color: #6b5a4b; margin-top: 10mm; line-height: 1.7; }
.cover .bar { width: 60mm; height: 3mm; background: linear-gradient(90deg,#c2570c,#e8a054); border-radius: 2mm; margin-top: 8mm; }
.part { font-size: 21pt; color: #a64b0a; font-weight: 600; margin: 0 0 6mm; padding-bottom: 2mm; border-bottom: 2px solid #e8c9a8; break-before: page; }
.part.first { break-before: auto; }
section.sec { margin-top: 9mm; break-inside: auto; }
section.sec > .hd { break-after: avoid; break-inside: avoid; }
section.sec h3 { font-size: 15pt; font-weight: 600; color: #3a2a1b; margin-bottom: 1.5mm; break-after: avoid; }
section.sec { break-inside: auto; }
.hd + figure, .hd + svg { break-before: avoid; }
.badge { display: inline-block; font-size: 8.5pt; background: #f4e7d6; color: #8a4a12; padding: 0.4mm 2.6mm; border-radius: 3mm; margin-bottom: 3mm; }
.badge.admin { background: #f3dcd9; color: #8a2a22; }
figure { margin: 2.5mm 0 3mm; break-inside: avoid; }
img.shot { width: 90%; margin: 0 auto; border: 1px solid #e0d2c0; border-radius: 2mm; box-shadow: 0 1px 4px rgba(60,40,20,.12); display: block; }
.dg { display: block; margin: 3mm 0 3mm; break-inside: avoid; border: 1px solid #eadcc9; border-radius: 2mm; background: #fffdf9; padding: 1mm; }
.lbl { font-size: 8.8pt; font-weight: 700; letter-spacing: .06em; text-transform: uppercase; color: #a64b0a; margin: 3.5mm 0 1mm; break-after: avoid; }
p { margin: 0 0 2mm; }
ol, ul { margin: 0 0 2mm; padding-left: 5.5mm; }
li { margin-bottom: 1.2mm; }
.tip { margin-top: 3mm; padding: 2mm 3mm; background: #fbf3e8; border-left: 3px solid #e8a054; border-radius: 1mm; break-inside: avoid; }
.warn { margin-top: 3mm; padding: 2mm 3mm; background: #fbe9e6; border-left: 3px solid #b3261e; border-radius: 1mm; break-inside: avoid; }
.intro h3 { font-size: 13pt; margin: 5mm 0 1.5mm; color: #3a2a1b; }
.toc .grp { font-weight: 600; color: #a64b0a; margin: 4mm 0 1mm; font-size: 11pt; }
.toc .i { display: flex; justify-content: space-between; border-bottom: 1px dotted #d9c7b2; padding: 0.6mm 0; font-size: 9.6pt; }
.toc .i span:last-child { color: #8a7a6a; font-size: 8.8pt; }
table.g { width: 100%; border-collapse: collapse; }
table.g td { padding: 1.6mm 2mm; border-bottom: 1px solid #e6dacb; vertical-align: top; }
table.g td:first-child { font-weight: 600; width: 36mm; color: #a64b0a; }
.cases { display: grid; grid-template-columns: 1fr; gap: 1.5mm; }
.cases div { border: 1px solid #ecdfce; border-radius: 1.5mm; padding: 1.5mm 3mm; background: #fffaf3; break-inside: avoid; }
.cases b { color: #a64b0a; }
`;

const wholeBadge = (w) => `<span class="badge ${w === "admin" ? "admin" : ""}">Quem usa: ${esc(WHO[w])}</span>`;
function section(s) {
  const imgs = (s.imgs ?? []).map(img).join("");
  return `<section class="sec" id="${anchor(s.id)}"><div class="hd"><h3>${esc(s.title)}</h3>${wholeBadge(s.who)}
    ${s.what ? `<p>${esc(s.what)}</p>` : ""}</div>${imgs}${s.diagram ? D[s.diagram] : ""}
    ${s.steps?.length ? `<div class="lbl">Como usar</div><ol>${s.steps.map((t) => `<li>${esc(t)}</li>`).join("")}</ol>` : ""}
    ${s.cases?.length ? `<div class="lbl">Situações comuns</div><div class="cases">${s.cases.map(([a, b]) => `<div><b>${esc(a)}:</b> ${esc(b)}</div>`).join("")}</div>` : ""}
    ${s.warn ? `<div class="warn"><b>Atenção:</b> ${esc(s.warn)}</div>` : ""}
    ${(s.tips ?? []).map((t) => `<div class="tip"><b>Dica:</b> ${esc(t)}</div>`).join("")}</section>`;
}

const parts = PARTS.map((name, pi) => ({ name, pi, secs: SECTIONS.filter((s) => s.part === pi) })).filter((p) => p.secs.length || p.pi === 7);
const toc = parts.map((p) => `<div class="grp">${esc(p.name)}</div>` + p.secs.map((s) => `<div class="i"><span>${esc(s.title)}</span><span>${esc(WHO[s.who])}</span></div>`).join("")).join("");
const body = parts.filter((p) => p.pi < 7).map((p, k) => `<h2 class="part ${k === 0 ? "first" : ""}">${esc(p.name)}</h2>${p.secs.map(section).join("")}`).join("");

const apendices = `<h2 class="part">8. Apêndices</h2>
<section class="sec"><h3>Rotina do dia, de ponta a ponta</h3><table class="g">${ROTINAS.map(([a, b]) => `<tr><td>${esc(a)}</td><td>${esc(b)}</td></tr>`).join("")}</table></section>
<section class="sec"><h3>Como o sistema funciona por baixo</h3><p>Para o Admin e o Owner: o sistema roda num site (Vercel) ligado a um banco de dados e login (Supabase). Cada mudança no código passa por testes automáticos antes de ir ao ar; o banco tem backup a cada hora e o histórico Audit não pode ser editado.</p>${D.bastidores}</section>
<section class="sec"><h3>Perguntas frequentes</h3>${FAQ.map(([q, a]) => `<p style="margin-top:2.5mm"><b>${esc(q)}</b><br>${esc(a)}</p>`).join("")}</section>
<section class="sec"><h3>Problemas comuns</h3><table class="g">${PROBLEMAS.map(([a, b]) => `<tr><td>${esc(a)}</td><td>${esc(b)}</td></tr>`).join("")}</table></section>
<section class="sec"><h3>Glossário</h3><table class="g">${GLOSSARIO.map(([k, v]) => `<tr><td>${esc(k)}</td><td>${esc(v)}</td></tr>`).join("")}</table></section>`;

const html = `<!doctype html><html lang="pt"><meta charset="utf-8"><title>Manual do Sistema — 47/48 Amiens &amp; Connolly Lodge</title><style>${CSS}</style><body>
<div class="cover"><img class="logo" src="${logo}"><h1>Manual do Sistema</h1><h2>47/48 Amiens &amp; Connolly Lodge</h2><div class="bar"></div>
<p>Guia completo, passo a passo, com telas reais e diagramas<br>Endereço do sistema: https://ds-lodge.vercel.app<br>Edição de dezembro de 2026</p></div>
<h2 class="part first" style="break-before:auto">Antes de começar</h2><div class="intro">${INTRO.map(([h, t]) => `<h3>${esc(h)}</h3><p>${esc(t)}</p>`).join("")}</div>
<h2 class="part">Sumário</h2><div class="toc">${toc}</div>
${body}${apendices}</body></html>`;

const out = path.join(root, "docs/manual/Manual-DS-Lodge-PT-completo");
writeFileSync(out + ".html", html);
const browser = await chromium.launch();
const page = await browser.newPage();
await page.goto("file://" + out + ".html");
await page.waitForTimeout(800);
await page.pdf({
  path: out + ".pdf", format: "A4", printBackground: true, displayHeaderFooter: true, headerTemplate: "<span></span>",
  footerTemplate: `<div style="font-size:8px;color:#8a7a6a;width:100%;text-align:center;font-family:Inter,sans-serif">47/48 Amiens &amp; Connolly Lodge · Manual do Sistema · Página <span class="pageNumber"></span>/<span class="totalPages"></span></div>`,
  margin: { top: "16mm", bottom: "18mm", left: "14mm", right: "14mm" },
});
await browser.close();
console.log("ok", out + ".pdf");
