// @vitest-environment jsdom
// Páginas SIMULADAS: provam as regras de leitura, não a compatibilidade com o Tesco real (isso é do piloto).
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

type Line = { product_id: string; description: string; pack_label: string | null; quantity: number | null; gross_cents: number | null; seen_cents: number[]; warnings: string[] };
type Result = { ok: boolean; reason?: string; draft: { external_ref: string | null; purchased_on: string | null; delivery_fee_cents: number | null; service_fee_cents: number | null; document_total_cents: number | null; estimated: boolean; warnings: string[]; lines: Line[] } };
const code = readFileSync("src/extension/tesco/capture.js", "utf8");
const diag = readFileSync("src/extension/tesco/diagnose.js", "utf8");
const load = (src: string, name: string) => new Function(`${src}; return globalThis.${name};`)();
const TODAY = "2026-12-20";
function capture(html: string, url = "https://www.tesco.ie/shop/en-IE/orders/123456789"): Result {
  document.body.innerHTML = html;
  return load(code, "dslodgeCapture")(document, new URL(url), TODAY);
}
const row = (id: string, title: string, rest: string) => `<li><a href="/shop/en-IE/products/${id}"><img alt=""></a><div><a href="/shop/en-IE/products/${id}">${title}</a>${rest}</div></li>`;
const page = (rows: string, foot = "", head = "<p>Order number: 123456789</p><p>Delivered on Tuesday 15 December 2026</p>") => `<main><h1>Your order</h1>${head}<ul>${rows}</ul>${foot}</main>`;
const MILK = row("252227824", "Tesco Fresh Milk 2L", "<p>Quantity: 3</p><p>€2.50 each</p><p>€7.50</p>");
const BREAD = row("252263544", "Brennans Bread 800G", "<p>Qty 1</p><p>€1.80</p>");
const FOOT = "<div><div>Subtotal</div><div>€9.30</div><div>Delivery charge</div><div>€5.00</div><div>Total</div><div>€14.30</div></div>";

describe("captura do pedido no Tesco", () => {
  it("lê linhas, referência, data, entrega e total", () => {
    const { ok, draft } = capture(page(MILK + BREAD, FOOT));
    expect(ok).toBe(true);
    expect(draft).toMatchObject({ external_ref: "123456789", purchased_on: "2026-12-15", delivery_fee_cents: 500, document_total_cents: 1430, estimated: false });
    expect(draft.lines).toMatchObject([
      { product_id: "252227824", description: "Tesco Fresh Milk 2L", pack_label: "2L", quantity: 3, gross_cents: 750 },
      { product_id: "252263544", quantity: 1, gross_cents: 180, pack_label: "800g" },
    ]);
  });
  it("quantidade desconhecida fica em branco: nunca vira zero nem um", () => {
    const l = capture(page(row("111111", "Eggs", "<p>€3.00</p>") + BREAD)).draft.lines[0];
    expect(l.quantity).toBeNull();
    expect(l.gross_cents).toBeNull();
    expect(l.seen_cents).toEqual([300]);
  });
  it("um só valor com quantidade > 1 e sem total: não adivinha se é unitário ou da linha", () => {
    const l = capture(page(row("111111", "Eggs", "<p>Qty 3</p><p>€6.00</p>") + BREAD)).draft.lines[0];
    expect(l).toMatchObject({ quantity: 3, gross_cents: null, seen_cents: [600] });
    expect(l.warnings).toContain("price_unclear");
  });
  it("o total do documento decide entre valor da linha e valor unitário", () => {
    const eggs = row("111111", "Eggs", "<p>Qty 3</p><p>€6.00</p>");
    expect(capture(page(eggs + BREAD, "<p>Total</p><p>€7.80</p>")).draft.lines[0].gross_cents).toBe(600);
    expect(capture(page(eggs + BREAD, "<p>Total</p><p>€19.80</p>")).draft.lines[0].gross_cents).toBe(1800);
    expect(capture(page(eggs + BREAD, "<p>Total</p><p>€11.11</p>")).draft.lines[0].gross_cents).toBeNull();
  });
  it("preço por kg, promoções e economia não são confundidos com o valor pago", () => {
    const l = capture(page(row("111111", "Cheddar 1kg", "<p>Qty 1</p><p>€5.00</p><p>€5.00/kg</p><p>Any 2 for €9.00</p><p>Save €1.20</p>") + BREAD)).draft.lines[0];
    expect(l.gross_cents).toBe(500);
    expect(l.warnings).toContain("discount_seen");
  });
  it("quantidades divergentes (pedido 3, entregue 2) exigem revisão", () => {
    const l = capture(page(row("111111", "Eggs", "<p>Quantity 3</p><p>2 delivered</p><p>€4.00</p>") + BREAD)).draft.lines[0];
    expect(l.quantity).toBeNull();
    expect(l.warnings).toContain("quantity_unclear");
  });
  it("marca substituto, indisponível e pedido ainda estimado", () => {
    const d = capture(page(row("111111", "Eggs", "<p>Substituted</p><p>Qty 1</p><p>€4.00</p>") + row("222222", "Ham", "<p>Unavailable</p>"), "<p>Estimated total</p><p>€4.00</p>")).draft;
    expect(d.lines[0].warnings).toContain("substitute");
    expect(d.lines[1].warnings).toContain("unavailable");
    expect(d.estimated).toBe(true);
    expect(d.document_total_cents).toBeNull();
  });
  it("ignora carrossel de recomendações", () => {
    const d = capture(page(BREAD, FOOT + `<section><h2>You might also like</h2><ul>${row("999999", "Biscuits", "<p>€1.00</p>")}</ul></section>`)).draft;
    expect(d.lines.map((l) => l.product_id)).toEqual(["252263544"]);
  });
  it("pedido com um só produto não engole os totais da página", () => {
    const d = capture(page(BREAD, "<p>Delivery charge</p><p>Free</p><p>Total</p><p>€1.80</p>")).draft;
    expect(d.lines[0].gross_cents).toBe(180);
    expect(d.delivery_fee_cents).toBe(0);
  });
  it("não usa data futura nem datas conflitantes", () => {
    expect(capture(page(BREAD, "", "<p>Delivery: 24 December 2026</p>")).draft.purchased_on).toBeNull();
    expect(capture(page(BREAD, "", "<p>Delivered 15 December 2026</p><p>Delivery 16 December 2026</p>")).draft.purchased_on).toBeNull();
  });
  it("recusa outro site (mesmo parecido), carrinho, checkout e página sem produtos", () => {
    for (const u of ["https://www.tesco.ie.evil.com/orders/1", "https://www.tesco.com/orders/1", "http://www.tesco.ie/orders/1"]) expect(capture(page(BREAD), u).reason).toBe("wrong_site");
    for (const p of ["trolley", "checkout", "basket"]) expect(capture(page(BREAD), `https://www.tesco.ie/shop/en-IE/${p}`).reason).toBe("not_an_order");
    expect(capture("<main><p>Sign in</p></main>").reason).toBe("no_products");
  });
  it("nada além dos campos da compra sai da página (endereço, nome, cartão)", () => {
    const out = JSON.stringify(capture(page(MILK + BREAD, FOOT + "<p>Deliver to Mary Murphy, 12 Main Street, D01 X2X2</p><p>Visa ending 4242</p><p>087 123 4567</p>")));
    for (const s of ["Mary", "Main Street", "X2X2", "4242", "087"]) expect(out).not.toContain(s);
  });
  it("texto hostil do título é só texto, limitado em tamanho", () => {
    const l = capture(page(row("111111", "&lt;img src=x onerror=alert(1)&gt;" + "a".repeat(900), "<p>Qty 1</p><p>€1.00</p>") + BREAD)).draft.lines[0];
    expect(l.description.length).toBeLessThanOrEqual(200);
  });
});

describe("diagnóstico para o piloto", () => {
  it("mostra a estrutura sem revelar textos pessoais", () => {
    document.body.innerHTML = page(MILK, FOOT + `<p class="addr" aria-label="Mary Murphy" data-testid="name-Mary99">Mary Murphy 12 Main Street</p><input value="mary@x.ie"><script>secret</script>`);
    const out: string = load(diag, "dslodgeDiagnose")(document);
    for (const s of ["Mary", "Murphy", "mary@x.ie", "secret", "12 Main", "252227824", "Milk"]) expect(out).not.toContain(s);
    expect(out).toContain("Quantity");
    expect(out).toContain("€9.99");
    expect(out).toContain("/products/");
  });
});
