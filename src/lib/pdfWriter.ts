// Escritor de PDF mínimo: páginas A4, texto Helvetica, linhas, retângulos e um logo JPEG.
// Coordenadas em pontos, origem no canto superior esquerdo (o PDF conta de baixo para cima; a conversão é aqui).
export const PAGE = { w: 595, h: 842 };

const W = (s: string) => s.split(" ").map(Number);
// Larguras da Helvetica, do espaço (32) ao til (126), em milésimos do corpo.
const REGULAR = W("278 278 355 556 556 889 667 191 333 333 389 584 278 333 278 278 556 556 556 556 556 556 556 556 556 556 278 278 584 584 584 556 1015 667 667 722 722 667 611 778 722 278 500 667 556 833 722 778 667 778 722 667 611 722 667 944 667 667 611 278 278 278 469 556 333 556 556 500 556 556 278 556 556 222 222 500 222 833 556 556 556 556 333 500 278 556 500 722 500 500 500 334 260 334 584");
const BOLD = W("278 333 474 556 556 889 722 238 333 333 389 584 278 333 278 278 556 556 556 556 556 556 556 556 556 556 333 333 584 584 584 611 975 722 722 722 722 667 611 778 722 278 556 722 611 833 722 778 667 778 722 667 611 722 667 944 667 667 611 333 278 333 584 556 333 556 611 556 611 556 333 611 611 278 278 556 278 889 611 611 611 611 389 556 333 611 556 778 556 556 500 389 280 389 584");
const CP1252: Record<string, number> = { "€": 0x80, "…": 0x85, "‘": 0x91, "’": 0x92, "“": 0x93, "”": 0x94, "•": 0x95, "–": 0x96, "—": 0x97 };
const PLAIN: Record<string, string> = { ł: "l", Ł: "L", đ: "d", Đ: "D", ı: "i", "→": ">", "−": "-", "\u202f": " " };

/** Texto na codificação do PDF; letra que a fonte não tem perde o acento, e o resto vira "?". */
function encode(text: string): string {
  return [...text.normalize("NFC")].map((c) => {
    const ok = (x: string) => { const n = x.charCodeAt(0); return x.length === 1 && ((n >= 32 && n <= 126) || (n >= 160 && n <= 255)); };
    if (ok(c)) return c;
    if (CP1252[c]) return String.fromCharCode(CP1252[c]);
    const base = PLAIN[c] ?? c.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
    return ok(base) ? base : /\s/.test(c) ? " " : "?";
  }).join("");
}

export function textWidth(text: string, size: number, bold = false): number {
  const table = bold ? BOLD : REGULAR;
  let total = 0;
  for (const c of text) {
    const n = (c === "\u00a0" ? " " : c === "·" ? "." : c.normalize("NFD")[0]).charCodeAt(0);
    total += n >= 32 && n <= 126 ? table[n - 32] : c === "…" ? 1000 : 584;
  }
  return (total * size) / 1000;
}

/** Corta o texto com reticências para caber na largura. */
export function fitText(text: string, size: number, max: number, bold = false): string {
  if (textWidth(text, size, bold) <= max) return text;
  let cut = [...text];
  while (cut.length > 1 && textWidth(`${cut.join("")}…`, size, bold) > max) cut = cut.slice(0, -1);
  return `${cut.join("").trimEnd()}…`;
}

const n2 = (n: number) => String(Math.round(n * 100) / 100);
const rgb = (hex: string) => [1, 3, 5].map((i) => n2(parseInt(hex.slice(i, i + 2), 16) / 255)).join(" ");
export type Jpeg = { jpeg: Uint8Array; width: number; height: number };
export type TextStyle = { size: number; bold?: boolean; color: string; align?: "left" | "right" | "center" };

export class PdfWriter {
  private pages: string[][] = [];
  private at = -1;
  constructor(private title: string, private logo?: Jpeg | null) {}
  get pageCount() { return this.pages.length; }
  addPage() { this.pages.push([]); this.at = this.pages.length - 1; }
  /** Volta a uma página já feita (rodapé com o total de páginas). */
  goTo(page: number) { this.at = page; }
  private op(s: string) { this.pages[this.at].push(s); }

  text(text: string, x: number, y: number, { size, bold, color, align = "left" }: TextStyle) {
    const w = align === "left" ? 0 : textWidth(text, size, bold) * (align === "right" ? 1 : 0.5);
    this.op(`BT ${rgb(color)} rg /${bold ? "F2" : "F1"} ${n2(size)} Tf 1 0 0 1 ${n2(x - w)} ${n2(PAGE.h - y)} Tm (${encode(text).replace(/[\\()]/g, "\\$&")}) Tj ET`);
  }
  rect(x: number, y: number, w: number, h: number, color: string) {
    this.op(`${rgb(color)} rg ${n2(x)} ${n2(PAGE.h - y - h)} ${n2(w)} ${n2(h)} re f`);
  }
  line(points: [number, number][], width: number, color: string) {
    this.op(`${rgb(color)} RG ${n2(width)} w 1 J 1 j ${points.map(([x, y], i) => `${n2(x)} ${n2(PAGE.h - y)} ${i ? "l" : "m"}`).join(" ")} S`);
  }
  drawLogo(x: number, y: number, w: number, h: number) {
    if (this.logo) this.op(`q ${n2(w)} 0 0 ${n2(h)} ${n2(x)} ${n2(PAGE.h - y - h)} cm /Logo Do Q`);
  }

  toBytes(): Uint8Array {
    const stream = (dict: string, data: string) => `<< ${dict}/Length ${data.length} >>\nstream\n${data}\nendstream`;
    const first = this.logo ? 7 : 6;
    const objects = [
      "<< /Type /Catalog /Pages 2 0 R /Lang (en-IE) /ViewerPreferences << /DisplayDocTitle true >> >>",
      `<< /Type /Pages /Count ${this.pages.length} /Kids [${this.pages.map((_, i) => `${first + i * 2} 0 R`).join(" ")}] >>`,
      "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>",
      "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>",
      `<< /Title (${encode(this.title).replace(/[\\()]/g, "\\$&")}) >>`,
      ...(this.logo ? [stream(`/Type /XObject /Subtype /Image /Width ${this.logo.width} /Height ${this.logo.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode `, binary(this.logo.jpeg))] : []),
      ...this.pages.flatMap((ops, i) => [
        `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PAGE.w} ${PAGE.h}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >>${this.logo ? " /XObject << /Logo 6 0 R >>" : ""} >> /Contents ${first + i * 2 + 1} 0 R >>`,
        stream("", ops.join("\n")),
      ]),
    ];
    let out = "%PDF-1.4\n%\u00e2\u00e3\u00cf\u00d3\n";
    const offsets = objects.map((o, i) => { const at = out.length; out += `${i + 1} 0 obj\n${o}\nendobj\n`; return at; });
    const xref = out.length;
    out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, "0")} 00000 n \n`).join("")}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R /Info 5 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
    const bytes = new Uint8Array(out.length);
    for (let i = 0; i < out.length; i++) bytes[i] = out.charCodeAt(i);
    return bytes;
  }
}

function binary(bytes: Uint8Array): string {
  let s = "";
  for (let i = 0; i < bytes.length; i += 8192) s += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return s;
}
