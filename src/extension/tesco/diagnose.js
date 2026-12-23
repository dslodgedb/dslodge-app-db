// Estrutura da página SEM conteúdo pessoal, para ajustar a leitura no piloto: letras viram x e números viram 9,
// menos uma lista curta de rótulos de compra. Nada é enviado: vai só para a área de transferência da pessoa.
globalThis.dslodgeDiagnose = (doc) => {
  const KEEP = new Set("total subtotal quantity qty delivery collection order number reference charge fee service bag each per kg save saving savings was clubcard price substituted substitution substitute unavailable delivered collected estimated guide free paid items item any for off".split(" "));
  const mask = (s) => s.replace(/\s+/g, " ").trim().replace(/[\p{L}]+|\d/gu, (w) => (/\d/.test(w) ? "9" : KEEP.has(w.toLowerCase()) ? w : "x")).slice(0, 80);
  const lines = [];
  const walk = (el, depth) => {
    if (lines.length >= 1500 || depth > 40 || /^(SCRIPT|STYLE|NOSCRIPT|TEMPLATE|SVG|IFRAME)$/i.test(el.tagName)) return;
    const own = [...el.childNodes].filter((n) => n.nodeType === 3).map((n) => n.nodeValue).join(" ");
    const href = el.getAttribute("href");
    const bits = [el.tagName.toLowerCase()];
    if (el.getAttribute("role")) bits.push(`role=${mask(el.getAttribute("role"))}`);
    if (el.getAttribute("type")) bits.push(`type=${mask(el.getAttribute("type"))}`);
    if (href) bits.push(/\/products\/\d+/.test(href) ? "href=/products/9" : "href=x");
    if (el.getAttribute("aria-label")) bits.push(`label="${mask(el.getAttribute("aria-label"))}"`);
    if (own.trim()) bits.push(`"${mask(own)}"`);
    lines.push(`${" ".repeat(depth)}${bits.join(" ")}`);
    for (const c of el.children) walk(c, depth + 1);
  };
  walk(doc.querySelector("main") ?? doc.body, 0);
  return lines.join("\n");
};
