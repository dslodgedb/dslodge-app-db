// Cabeçalhos de segurança do site (vercel.json): CSP restritiva e permissões desligadas.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const cfg = JSON.parse(readFileSync("vercel.json", "utf8")) as { headers: { source: string; headers: { key: string; value: string }[] }[] };
const h = Object.fromEntries(cfg.headers.find((x) => x.source === "/(.*)")!.headers.map((x) => [x.key.toLowerCase(), x.value]));
const dir = (name: string) => (h["content-security-policy"] ?? "").split(";").map((s) => s.trim()).find((s) => s.startsWith(name + " "));

describe("cabeçalhos de segurança", () => {
  it("tem Content-Security-Policy", () => expect(h["content-security-policy"]).toBeTruthy());
  it("scripts só do próprio site (sem inline nem eval)", () => {
    expect(dir("script-src")).toBe("script-src 'self'");
    expect(dir("default-src")).toBe("default-src 'self'");
  });
  it("sem plugins, base e formulários só do site, sem ser embutido", () => {
    expect(dir("object-src")).toBe("object-src 'none'");
    expect(dir("base-uri")).toBe("base-uri 'self'");
    expect(dir("form-action")).toBe("form-action 'self'");
    expect(dir("frame-ancestors")).toBe("frame-ancestors 'none'");
  });
  it("conexões só com o próprio site e o Supabase", () => {
    const c = dir("connect-src")!;
    expect(c).toContain("'self'");
    expect(c).toContain("https://*.supabase.co");
    expect(c).not.toMatch(/\*(\s|$)/);
  });
  it("service worker, manifest, fontes e imagens locais", () => {
    expect(dir("worker-src")).toBe("worker-src 'self'");
    expect(dir("manifest-src")).toBe("manifest-src 'self'");
    expect(dir("font-src")).toContain("'self'");
    expect(dir("img-src")).toContain("data:");
  });
  it("vídeos só do próprio site e do Supabase (Procedures)", () => expect(dir("media-src")).toBe("media-src 'self' https://*.supabase.co"));
  it("Permissions-Policy desliga câmera, microfone e geolocalização", () => {
    const p = h["permissions-policy"] ?? "";
    for (const f of ["camera", "microphone", "geolocation"]) expect(p).toContain(`${f}=()`);
  });
  it("mantém os cabeçalhos que já existiam", () => {
    expect(h["x-frame-options"]).toBe("DENY");
    expect(h["x-content-type-options"]).toBe("nosniff");
    expect(h["referrer-policy"]).toBe("same-origin");
  });
});
