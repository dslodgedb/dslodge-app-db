// Leitura (somente leitura) de um pedido finalizado no Tesco Ireland.
// Não usa seletores nem classes do Tesco: parte do link /products/<id> e dos valores em € visíveis.
// Regra de ouro: o que não dá para afirmar fica null para a pessoa preencher. Nunca vira zero, um ou palpite.
globalThis.dslodgeCapture = (doc, url, today) => {
  const PRODUCT = /\/products\/(\d{5,12})(?:[/?#]|$)/;
  const HOSTS = ["www.tesco.ie", "tesco.ie"];
  const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
  const EURO = /€\s?(\d{1,3}(?:,\d{3})+|\d+)(?:\.(\d{2}))?(?!\d)/g;
  const cents = (whole, dec) => Number(whole.replace(/,/g, "")) * 100 + Number(dec ?? 0);
  const uniq = (xs) => [...new Set(xs)];
  const only = (xs) => (uniq(xs).length === 1 ? xs[0] : null);

  if (url.protocol !== "https:" || !HOSTS.includes(url.hostname)) return { ok: false, reason: "wrong_site" };
  if (/\/(trolley|basket|checkout|slots?)(\/|$)/i.test(url.pathname)) return { ok: false, reason: "not_an_order" };

  // Texto visível com quebra de linha entre blocos.
  const textOf = (root) => {
    let out = "";
    const walk = (n) => {
      if (n.nodeType === 3) { out += n.nodeValue.replace(/\s+/g, " "); return; }
      if (n.nodeType !== 1 || /^(SCRIPT|STYLE|NOSCRIPT|TEMPLATE|SVG)$/i.test(n.tagName)) return;
      const st = doc.defaultView.getComputedStyle(n);
      if (st.display === "none" || st.visibility === "hidden") return;
      const block = n.tagName === "BR" || !/^(inline|contents)/.test(st.display || "inline");
      if (block) out += "\n";
      n.childNodes.forEach(walk);
      if (block) out += "\n";
    };
    walk(root);
    return out.replace(/[ \u00a0]+/g, " ").replace(/ ?\n[\s]*/g, "\n").trim();
  };
  const idOf = (a) => PRODUCT.exec(a.getAttribute("href") ?? "")?.[1];
  const idsIn = (el) => uniq([...el.querySelectorAll('a[href*="/products/"]')].map(idOf).filter(Boolean));

  const isPromo = (a) => {
    for (let e = a.parentElement; e && e !== doc.body; e = e.parentElement) {
      if (e.tagName === "ASIDE") return true;
      const h = e.querySelector(":scope > h2, :scope > h3, :scope > h4, :scope > header");
      if (h && /might (also )?like|recommend|favourites|sponsored|you may|inspired|frequently bought/i.test(h.textContent)) return true;
    }
    return false;
  };

  // Linha = maior bloco que contém só aquele produto e não invade os totais da página.
  const boxes = [];
  for (const a of doc.querySelectorAll('a[href*="/products/"]')) {
    const id = idOf(a);
    if (!id || boxes.some((b) => b.el.contains(a)) || isPromo(a)) continue;
    let el = a;
    while (el.parentElement && el.parentElement !== doc.body) {
      const p = el.parentElement;
      if (idsIn(p).length > 1 || p.querySelector("h1") || /\b(sub)?total\b/i.test(p.textContent)) break;
      el = p;
    }
    boxes.push({ id, el });
  }
  if (!boxes.length) return { ok: false, reason: "no_products" };

  const packOf = (title) => {
    const m = /(?:(\d+)\s*[x×]\s*)?(\d+(?:\.\d+)?)\s*(kg|g|ml|cl|l|litres?|pints?|pack|pk)\b(?!.*\d\s*(?:kg|g|ml|cl|l|litres?|pints?|pack|pk)\b)/i.exec(title);
    if (!m) return null;
    const u = m[3].toLowerCase();
    const size = /^(l|litre)/.test(u) ? `${m[2]}L` : /^(pack|pk)/.test(u) ? `${m[2]} pack` : /^pint/.test(u) ? `${m[2]} pint` : m[2] + u;
    return m[1] ? `${m[1]} x ${size}` : size;
  };

  const readLine = ({ id, el }) => {
    const text = textOf(el);
    const warnings = [];
    const title = [...el.querySelectorAll('a[href*="/products/"]')]
      .map((a) => a.textContent.trim() || a.querySelector("img")?.alt || a.getAttribute("aria-label") || "")
      .reduce((x, y) => (y.length > x.length ? y : x), "").replace(/\s+/g, " ").trim().slice(0, 200);

    const body = text.split("\n").filter((l) => l.replace(/\s+/g, " ").trim() !== title).join("\n");
    const qs = [...el.querySelectorAll('input[type="number"], [role="spinbutton"]')].map((i) => Number(i.value ?? i.getAttribute("aria-valuenow")));
    for (const re of [/\b(?:qty|quantity)\.?\s*:?\s*(\d{1,3})(?!\d)/gi, /\b(\d{1,3})\s*[x×]\s*€/gi, /\b(\d{1,3})\s*(?:items?|delivered|picked)\b/gi])
      for (const m of body.matchAll(re)) qs.push(Number(m[1]));
    const valid = qs.filter((q) => Number.isInteger(q) && q > 0);
    const quantity = valid.length === qs.length ? only(valid) : null;
    if (quantity === null) warnings.push("quantity_unclear");

    const totals = [], units = [];
    let discount = false;
    for (const m of body.matchAll(EURO)) {
      const before = body.slice(Math.max(0, m.index - 30), m.index), after = body.slice(m.index + m[0].length, m.index + m[0].length + 20);
      const c = cents(m[1], m[2]);
      if (/[-−]\s*$/.test(before) || /(\bsav(e|ed|ing|ings)|\bwas|\bany \d+ for|\b\d+ for|\boff|clubcard price)\s*:?\s*$/i.test(before) || /^\s*(off\b|clubcard)/i.test(after)) discount = true;
      else if (/^\s*(each|ea)\b/i.test(after) || /\d\s*[x×]\s*$/i.test(before)) units.push(c);
      else if (!/^\s*(\/|per\b)/i.test(after)) totals.push(c);
    }
    if (discount) warnings.push("discount_seen");
    if (/\bsubstitut/i.test(body)) warnings.push("substitute");
    if (/\b(unavailable|out of stock|not delivered|not available|refunded)\b/i.test(body)) warnings.push("unavailable");

    const t = uniq(totals), u = only(units);
    let gross = null;
    if (quantity !== null && u !== null && t.includes(u * quantity)) gross = u * quantity;
    else if (quantity === 1 && t.length === 1) gross = t[0];
    else if (quantity !== null && quantity > 1 && t.length === 2 && Math.min(...t) * quantity === Math.max(...t)) gross = Math.max(...t);
    return { product_id: id, description: title, pack_label: packOf(title), quantity, gross_cents: gross, seen_cents: uniq([...totals, ...units]).slice(0, 10), warnings, single: t.length === 1 && u === null ? t[0] : null };
  };
  const lines = boxes.slice(0, 300).map(readLine);

  // Texto da página sem as linhas de produto.
  const all = textOf(doc.body).split("\n");
  const labelled = (re) => {
    const found = [];
    all.forEach((l, i) => {
      const m = re.exec(l);
      if (!m) return;
      const rest = l.slice(m[0].length).trim() || all[i + 1] || "";
      const e = /^€\s?(\d{1,3}(?:,\d{3})+|\d+)(?:\.(\d{2}))?$/.exec(rest);
      if (e) found.push(cents(e[1], e[2]));
      else if (/^free$/i.test(rest)) found.push(0);
    });
    return found.length ? only(found) : null;
  };
  const total = labelled(/^(order total|grand total|total( (paid|cost|charged|to pay))?|amount paid)\s*:?\s*(?=€|$)/i);
  const delivery = labelled(/^(delivery|collection|click (and|&|\+) collect)( (charge|fee|cost))\s*:?\s*(?=€|free|$)/i);
  const service = labelled(/^(service|bag|picking|minimum basket)( (charge|fee))s?\s*:?\s*(?=€|free|$)/i);

  // O total do documento é a única evidência que decide "valor da linha" x "valor unitário".
  const open = lines.filter((l) => l.gross_cents === null);
  if (total !== null && open.length && open.every((l) => l.quantity !== null && l.single !== null)) {
    const base = lines.reduce((s, l) => s + (l.gross_cents ?? 0), 0) + (delivery ?? 0) + (service ?? 0);
    const asLine = base + open.reduce((s, l) => s + l.single, 0), asUnit = base + open.reduce((s, l) => s + l.single * l.quantity, 0);
    if (asLine === total) open.forEach((l) => { l.gross_cents = l.single; });
    else if (asUnit === total) open.forEach((l) => { l.gross_cents = l.single * l.quantity; });
  }
  for (const l of lines) { if (l.gross_cents === null) l.warnings.push("price_unclear"); delete l.single; }

  const isoOf = (s) => {
    let y, mo, d;
    let m = /\b(\d{1,2})(?:st|nd|rd|th)?\s+([a-z]{3})[a-z]*\.?,?\s+(20\d\d)\b/i.exec(s);
    if (m) [d, mo, y] = [Number(m[1]), MONTHS.indexOf(m[2].toLowerCase()) + 1, m[3]];
    else if ((m = /\b(\d{1,2})\/(\d{1,2})\/(20\d\d)\b/.exec(s))) [d, mo, y] = [Number(m[1]), Number(m[2]), m[3]];
    else return null;
    const iso = `${y}-${String(mo).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
    const dt = new Date(`${iso}T00:00:00Z`);
    return !Number.isNaN(dt.getTime()) && dt.toISOString().slice(0, 10) === iso && iso <= today ? iso : "invalid";
  };
  const dateNear = (re) => {
    const found = [];
    all.forEach((l, i) => { if (re.test(l)) { const v = isoOf(l) ?? isoOf(all[i + 1] ?? ""); if (v) found.push(v); } });
    const v = found.length ? only(found) : undefined;
    return v === "invalid" ? null : v;
  };
  // undefined = rótulo ausente (tenta o próximo); null = conflito ou data futura (não insiste).
  const received = dateNear(/\b(delivered|delivery|collected|collection)\b/i);
  const purchased = received === undefined ? dateNear(/\b(order(ed)?( was)? (placed|on|date)|ordered|placed on)\b/i) ?? null : received;

  const refs = [...all.join("\n").matchAll(/\border\s*(?:number|no\.?|ref(?:erence)?|#)\s*[:#]?\s*([A-Z0-9][A-Z0-9-]{4,29})\b/gi)].map((m) => m[1]).filter((r) => /\d{4}/.test(r));
  const ref = refs.length ? only(refs) : /\/orders?\/([\w-]*\d{5,}[\w-]*)/i.exec(url.pathname)?.[1]?.slice(0, 30) ?? null;

  const warnings = [];
  if (!ref) warnings.push("no_order_ref");
  if (!purchased) warnings.push("no_date");
  if (total === null) warnings.push("no_total");
  return {
    ok: true,
    draft: {
      schema: 1, source_type: "tesco_page", supplier_code: "TSC", currency: "EUR", external_ref: ref, purchased_on: purchased,
      delivery_fee_cents: delivery, service_fee_cents: service, document_total_cents: total,
      estimated: /\b(estimated|guide price)\b/i.test(all.join("\n")), warnings, lines,
    },
  };
};
