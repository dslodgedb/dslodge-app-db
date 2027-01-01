// Prova do print do PASS no navegador, com os cabeçalhos do vercel.json e um banco de mentira (só dados fictícios).
// Uso: VITE_SUPABASE_URL=https://e2e.supabase.co VITE_SUPABASE_ANON_KEY=x npm run build && node tests/e2e/pass-check-in.e2e.cjs
// DIST e VERCEL_JSON trocam a pasta servida e o arquivo de cabeçalhos; SHOTS grava os prints das telas.
const http = require("node:http"), fs = require("node:fs"), path = require("node:path");
const { chromium } = require("playwright");
const ROOT = path.join(__dirname, "../..");
const DIST = process.env.DIST ?? path.join(ROOT, "dist");
const RULES = JSON.parse(fs.readFileSync(process.env.VERCEL_JSON ?? path.join(ROOT, "vercel.json"), "utf8")).headers;
const SHOTS = process.env.SHOTS;
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".jpg": "image/jpeg", ".svg": "image/svg+xml", ".png": "image/png", ".webmanifest": "application/manifest+json", ".woff2": "font/woff2" };
const PPSN = "0000000X";
const ROWAN = ["Rowan", "Ellis", "900123", "08/05/1986"];

const server = http.createServer((req, res) => {
  const url = new URL(req.url, "http://x").pathname;
  for (const rule of RULES) if (new RegExp(`^${rule.source}$`).test(url)) for (const h of rule.headers) res.setHeader(h.key, h.value);
  const file = path.join(DIST, url);
  const found = file.startsWith(DIST) && fs.existsSync(file) && fs.statSync(file).isFile() ? file : path.join(DIST, "index.html");
  res.setHeader("content-type", TYPES[path.extname(found)] ?? "application/octet-stream");
  fs.createReadStream(found).pipe(res);
});

/** Tela "Booking Details" do PASS, fictícia, com as medidas da real em 1192 px. */
const passScreen = (width) => {
  const one = width < 900, rows = [
    [["Booking Dates:", "30/12/2026 - 31/12/2026"], ["# of Adults:", "1"], ["# of Children:", "0"]],
    [["First Name:", "Rowan"], ["PPSN:", PPSN], ["Household ID:", "-"]],
    [["Last Name:", "Ellis"], ["Gender:", "Male"], ["Nationality:", "Irish"]],
    [["PASS ID:", "900123"], ["Date of Birth:", "08/05/1986"], ["Region:", "Dublin"]],
  ];
  return `<body style="margin:0;font:14px Arial;color:#333;background:#fff"><h2 style="font-size:20px;margin:24px 30px">Booking Details</h2><div style="display:grid;gap:22px 0;padding:0 30px;grid-template-columns:repeat(${one ? 2 : 3},1fr)">${
    rows.flat().map(([l, v]) => `<div><b style="font-size:14px">${l}</b><div style="margin-top:8px">${v}</div></div>`).join("")}</div></body>`;
};

const LODGES = [{ id: "a", code: "AMIENS", name: "Amiens St.", short_name: "Amiens", has_dinner: true, has_laundry: true }, { id: "c", code: "CONNOLLY", name: "Connolly", short_name: "Connolly", has_dinner: false, has_laundry: true }];
const bed = (o) => ({ lodge_id: "a", lodge_code: "AMIENS", room_id: "x", room_kind: "room", room_code: "1", room_sort: 1, bed_id: "b1", bed_number: 1, bed_label: "1A", bed_status: "in_use", stay_id: null, stay_status: null, ...o });
const stay = (o) => ({ id: "s1", lodge_id: "a", lodge_code: "AMIENS", room_code: "1", room_kind: "room", bed_number: 1, bed_label: "1A", status: "active", admitted_at: "2027-01-02T12:00:00Z", ended_at: null, end_reason: null, out_reason: null, transfer_from_stay_id: null, version: 1, ...o });
const person = (id) => ({ id, first_name: "Rowan", last_name: "Ellis", date_of_birth: "1986-05-08", pass_id: "900123", notes: null });
const OLD = { resident_id: "r7", first_name: "Rowan", last_name: "Ellis", date_of_birth: null, last_ended_at: "2026-10-01T10:00:00Z", last_house: "Connolly", blacklisted: true };
let possible = [];
const ANSWERS = {
  "rest/staff": [{ id: "st", user_id: "u", role: "station", full_name: "Amiens Reception", display_name: "Amiens Reception", home_lodge_id: "a", active: true, must_change_password: false }],
  "rest/lodges": LODGES, "rest/bed_occupancy": [bed({}), bed({ bed_id: "b2", bed_number: 2, bed_label: "1B" })], "rpc/is_active_staff": true,
  "rpc/server_now": () => new Date().toISOString(), "rpc/find_possible_former": () => possible,
  "rpc/open_resident_profile": ({ p_resident: id }) => ({ resident: person(id), stays: [stay(id === "rc" ? { lodge_id: "c", lodge_code: "CONNOLLY", bed_label: "9A" } : {})] }),
};

let failures = 0;
const check = (name, ok, detail = "") => { console.log(`${ok ? "ok  " : "FAIL"} ${name}${ok ? "" : ` ${detail}`}`); if (!ok) failures++; };
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

(async () => {
  await new Promise((r) => server.listen(0, r));
  const base = `http://localhost:${server.address().port}`;
  const browser = await chromium.launch();
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, locale: "en-IE", timezoneId: "Europe/Dublin", serviceWorkers: "block" });
  const sent = [], outside = [], console_ = [];
  const jwt = [{ alg: "HS256" }, { sub: "u", exp: 4102444800, role: "authenticated" }].map((x) => Buffer.from(JSON.stringify(x)).toString("base64url")).join(".") + ".x";
  await context.addInitScript(([token]) => {
    localStorage.setItem("dslodge.auth", JSON.stringify({ access_token: token, refresh_token: "x", token_type: "bearer", expires_in: 3600, expires_at: 4102444800, user: { id: "u", aud: "authenticated", email: "e2e@example.com" } }));
    window.prints = 0;
    window.print = () => { window.prints += 1; };
  }, [jwt]);
  context.on("request", (r) => {
    const url = new URL(r.url());
    sent.push({ url: r.url(), type: r.headers()["content-type"] ?? "", body: r.postData() ?? "" });
    if (/^(https?|wss?):$/.test(url.protocol) && url.origin !== base && !url.hostname.endsWith(".supabase.co")) outside.push(r.url());
  });
  await context.route(/supabase\.co/, (route) => {
    const r = route.request(), url = new URL(r.url());
    const cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*" };
    if (r.method() === "OPTIONS") return route.fulfill({ status: 204, headers: cors });
    const rpc = url.pathname.match(/\/rpc\/(.+)$/)?.[1];
    const key = rpc ? `rpc/${rpc}` : `rest/${url.pathname.split("/").pop()}`;
    let body = ANSWERS[key] ?? [];
    if (typeof body === "function") body = body(JSON.parse(r.postData() || "{}"));
    if ((r.headers().accept ?? "").includes("pgrst.object")) body = Array.isArray(body) ? body[0] ?? null : body;
    return route.fulfill({ status: 200, headers: cors, contentType: "application/json", body: JSON.stringify(body) });
  });

  // A tela do PASS é desenhada em outra janela; só a imagem dela entra no sistema.
  const shots = {};
  for (const [name, width, scale] of [["1192", 1192, 1], ["800", 800, 1], ["2384", 1192, 2]]) {
    const pass = await browser.newPage({ viewport: { width, height: 647 }, deviceScaleFactor: scale });
    await pass.setContent(passScreen(width));
    shots[name] = (await pass.screenshot()).toString("base64");
    await pass.close();
  }
  const page = await context.newPage();
  page.on("console", (m) => { if (m.type() === "error") console_.push(m.text()); });
  const shot = async (name) => {
    if (!SHOTS) return;
    for (const [v, width, height] of [["desktop", 1280, 900], ["mobile", 375, 812]]) {
      await page.setViewportSize({ width, height });
      await page.waitForTimeout(250);
      await page.screenshot({ path: path.join(SHOTS, `${name}__${v}.png`) });
      if (v === "mobile") await page.evaluate(() => document.querySelector("dialog[open]")?.scrollTo(0, 99999)), await page.screenshot({ path: path.join(SHOTS, `${name}__${v}-end.png`) });
    }
    await page.setViewportSize({ width: 1280, height: 900 });
  };
  const open = async () => {
    await page.goto(`${base}/residents`);
    await page.getByRole("button", { name: "Admit Resident" }).first().click();
    await page.locator("dialog[open]").waitFor();
  };
  const paste = (image, type = "image/png") => page.evaluate(([data, t]) => {
    const files = new DataTransfer();
    files.items.add(new File([Uint8Array.from(atob(data), (c) => c.charCodeAt(0))], "print", { type: t }));
    document.activeElement.dispatchEvent(new ClipboardEvent("paste", { clipboardData: files, bubbles: true, cancelable: true }));
  }, [image, type]);
  const fields = () => page.evaluate(() => ["First name", "Surname", "PASS ID", "Date of birth"].map((label) =>
    [...document.querySelectorAll("dialog label")].find((l) => l.textContent.trim().startsWith(label))?.querySelector("input")?.value ?? null));
  const read = async () => {
    await page.waitForTimeout(50);
    for (let i = 0; i < 200 && (await page.getByText("Reading the screenshot…").count()); i++) await page.waitForTimeout(250);
    return fields();
  };

  for (const name of ["1192", "800", "2384"]) {
    await open();
    if (name === "1192") await shot("1-empty");
    const began = Date.now();
    await paste(shots[name]);
    const got = await read();
    check(`print de ${name} px: 4 campos exatos (${Date.now() - began} ms)`, same(got, ROWAN), JSON.stringify(got) + " " + (await page.locator("dialog [role=alert]").allTextContents()).join(" | "));
  }
  await paste(shots["800"]);
  check("segunda leitura na mesma janela", same(await read(), ROWAN));
  await page.waitForTimeout(600);
  check("nada é gravado sem clicar", !sent.some((r) => r.url.includes("admit_resident")));
  await shot("2-read");
  await paste(Buffer.from("isto não é imagem").toString("base64"));
  await page.getByText("Use an image file up to 10 MB.").waitFor({ timeout: 5000 }).then(() => check("arquivo estragado é recusado", true), () => check("arquivo estragado é recusado", false));
  await shot("3-error");
  possible = [OLD];
  await open();
  await paste(shots["1192"]);
  await read();
  const asked = await page.getByText("Possible former resident").waitFor({ timeout: 5000 }).then(() => true, () => false);
  check("ex-residente sugerido e Admit desligado", asked && (await page.locator("dialog button.primary").isDisabled()));
  await shot("4-former");

  await page.goto(`${base}/residents/ra`);
  await page.getByRole("link", { name: "Print check-in sheet" }).waitFor({ timeout: 8000 }).then(() => check("perfil mostra a folha", true), () => check("perfil mostra a folha", false));
  await shot("5-profile");
  for (const [id, house, name] of [["ra", "47/48 Amiens House Rules and Accommodation Standards Policy", "amiens"], ["rc", "Connolly Lodge House Rules and Accommodation Standards Policy", "connolly"]]) {
    await page.goto(`${base}/residents/${id}/check-in-sheet`);
    await page.getByText(house, { exact: true }).waitFor({ timeout: 8000 }).catch(() => undefined);
    await page.waitForTimeout(900);
    check(`${name}: impressão pedida uma vez`, (await page.evaluate(() => window.prints)) === 1);
    const pdf = await page.pdf({ preferCSSPageSize: true, printBackground: true });
    check(`${name}: PDF com duas páginas`, (pdf.toString("latin1").match(/\/Type\s*\/Page\b/g) ?? []).length === 2);
    if (SHOTS) fs.writeFileSync(path.join(SHOTS, `sheet-${name}.pdf`), pdf);
  }

  check("PPSN em nenhuma requisição", !sent.some((r) => r.url.includes(PPSN) || r.body.includes(PPSN)));
  check("nenhuma imagem enviada", !sent.some((r) => r.type.startsWith("image/") || r.type.startsWith("multipart/") || r.body.length > 5000));
  check("nada sai do site, fora o banco", outside.length === 0, outside.join(" "));
  const odd = [...new Set(console_)].filter((m) => !/WebSocket|data:application\/octet-stream|connect-src/.test(m));
  if (odd.length) console.log("console:", odd.map((m) => m.slice(0, 200)));
  await browser.close();
  server.closeAllConnections();
  server.close();
  console.log(failures ? `${failures} falha(s)` : "tudo certo");
  process.exit(failures ? 1 : 0);
})();
