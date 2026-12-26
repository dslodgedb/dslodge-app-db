// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

let management = false;
let notices: unknown[] = [];
const rpc = vi.fn(async (_n: string, _a?: unknown) => ({ data: "new-id", error: null }));
function query(result: unknown) {
  const q: Record<string, unknown> = {};
  for (const m of ["select", "order", "limit", "eq"]) q[m] = () => q;
  q.then = (resolve: (v: unknown) => void) => resolve({ data: result, error: null });
  return q;
}
vi.mock("@/lib/supabase", () => ({ supabaseConfigured: true, supabase: { rpc: (n: string, a: unknown) => rpc(n, a), from: () => query(notices) } }));
vi.mock("@/auth/AuthProvider", () => ({
  useAuth: () => ({
    isManagement: management,
    lodges: [{ id: "a", code: "AMIENS", name: "Amiens St.", short_name: "Amiens" }, { id: "c", code: "CONNOLLY", name: "Connolly Lodge", short_name: "Connolly" }],
    serverOffsetMs: 0,
  }),
}));

import { I18nProvider } from "@/i18n";
import { NoticeBoard } from "./NoticeBoard";

beforeAll(() => {
  HTMLDialogElement.prototype.showModal = function () { this.setAttribute("open", ""); };
  HTMLDialogElement.prototype.close = function () { this.removeAttribute("open"); };
});
beforeEach(() => {
  management = false;
  notices = [
    { id: "n1", body: "Fire drill on Friday at 11:00.", lodge_id: null, created_at: "2026-11-30T15:20:00Z", expires_at: null },
    { id: "n2", body: "Boiler service at Amiens on Monday.", lodge_id: "a", created_at: "2026-11-29T10:00:00Z", expires_at: null },
  ];
});
afterEach(() => { cleanup(); rpc.mockClear(); });
const show = () => render(<I18nProvider><NoticeBoard /></I18nProvider>);

const type = (d: HTMLElement, text: string) => { const el = within(d).getByRole("textbox", { name: "Notice" }); el.textContent = text; fireEvent.input(el); return el; };
const pick = (el: HTMLElement, from: number, to: number) => {
  const r = document.createRange(); r.setStart(el.firstChild!, from); r.setEnd(el.firstChild!, to);
  const s = window.getSelection()!; s.removeAllRanges(); s.addRange(r); fireEvent(document, new Event("selectionchange"));
};

describe("Notice Board", () => {
  it("o Admin destaca um trecho e muda a cor; todos veem o texto formatado, sem marcas", async () => {
    management = true;
    show();
    fireEvent.click(await screen.findByRole("button", { name: "New Notice" }));
    const d = screen.getByRole("dialog");
    pick(type(d, "Fire drill Friday"), 0, 10);
    fireEvent.click(within(d).getByRole("button", { name: "Bold" }));
    fireEvent.click(within(d).getByRole("button", { name: "Red text" }));
    expect(within(d).getByRole("button", { name: "Red text" }).getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(within(d).getByRole("button", { name: "Post notice" }));
    await waitFor(() => expect(rpc).toHaveBeenCalledWith("post_notice", { p_body: "[b red]Fire drill[/] Friday", p_lodge: null, p_expires_at: null }));
  });
  it("aviso formatado aparece com estilo e HTML digitado é só texto", async () => {
    notices = [{ id: "n1", body: "[yellow-mark]Lift[/] out <img src=x>", lodge_id: null, created_at: "2026-11-30T15:20:00Z", expires_at: null }];
    const { container } = show();
    expect((await screen.findByText("Lift")).className).toBe("nt-mark-yellow");
    expect(container.querySelector(".notice-body")!.textContent).toBe("Lift out <img src=x>");
    expect(container.querySelector(".notice-body img")).toBeNull();
  });
  it("Enter usa a posição atual do cursor, mesmo antes do aviso do navegador", async () => {
    management = true;
    show();
    fireEvent.click(await screen.findByRole("button", { name: "New Notice" }));
    const el = type(screen.getByRole("dialog"), "First");
    const r = document.createRange(); r.setStart(el.firstChild!, 5); r.collapse(true);
    const s = window.getSelection()!; s.removeAllRanges(); s.addRange(r);
    fireEvent.keyDown(el, { key: "Enter" });
    expect(el.textContent).toBe("First\n");
  });
  it("a janela abre com o cursor no texto, não no botão de fechar", async () => {
    management = true;
    show();
    fireEvent.click(await screen.findByRole("button", { name: "New Notice" }));
    expect(screen.getByRole("textbox", { name: "Notice" }).hasAttribute("autofocus")).toBe(true);
  });
  it("colar traz só texto; Ctrl+Z desfaz; vazio ou longo demais não publica", async () => {
    management = true;
    show();
    fireEvent.click(await screen.findByRole("button", { name: "New Notice" }));
    const d = screen.getByRole("dialog"), post = within(d).getByRole("button", { name: "Post notice" }) as HTMLButtonElement;
    expect(post.disabled).toBe(true);
    const el = within(d).getByRole("textbox", { name: "Notice" });
    fireEvent.paste(el, { clipboardData: { getData: (k: string) => (k === "text/plain" ? "a\r\nb" : "<b>a</b>") } });
    expect(el.innerHTML).toBe("a\nb");
    expect(post.disabled).toBe(false);
    fireEvent.keyDown(el, { key: "z", ctrlKey: true });
    expect(el.textContent).toBe("");
    type(d, "x".repeat(1001));
    expect(post.disabled).toBe(true);
  });
  it("a equipe vê os avisos assinados por 'Management' e não tem botões de edição", async () => {
    show();
    expect(await screen.findByText("Fire drill on Friday at 11:00.")).toBeTruthy();
    expect(screen.getAllByText(/Management/).length).toBeGreaterThanOrEqual(2);
    expect(screen.queryByRole("button", { name: "New Notice" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Remove" })).toBeNull();
  });
  it("sem avisos, a equipe não vê o quadro", async () => {
    notices = [];
    const { container } = show();
    await waitFor(() => expect(container.querySelector(".notice-board")).toBeNull());
  });
  it("o Admin publica um aviso para as duas casas", async () => {
    management = true;
    show();
    fireEvent.click(await screen.findByRole("button", { name: "New Notice" }));
    const d = screen.getByRole("dialog");
    type(d, "Team meeting on Wednesday at 14:00.");
    fireEvent.click(within(d).getByRole("button", { name: "Post notice" }));
    await waitFor(() => expect(rpc).toHaveBeenCalledWith("post_notice", { p_body: "Team meeting on Wednesday at 14:00.", p_lodge: null, p_expires_at: null }));
  });
  it("o Admin escolhe uma casa só e remove um aviso", async () => {
    management = true;
    show();
    fireEvent.click(await screen.findByRole("button", { name: "New Notice" }));
    const d = screen.getByRole("dialog");
    type(d, "Connolly: lift out of service.");
    fireEvent.change(within(d).getByLabelText("For"), { target: { value: "c" } });
    fireEvent.click(within(d).getByRole("button", { name: "Post notice" }));
    await waitFor(() => expect(rpc).toHaveBeenCalledWith("post_notice", { p_body: "Connolly: lift out of service.", p_lodge: "c", p_expires_at: null }));
    fireEvent.click((await screen.findAllByRole("button", { name: "Remove" }))[0]);
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Remove notice" }));
    await waitFor(() => expect(rpc).toHaveBeenCalledWith("remove_notice", { p_id: "n1" }));
  });
});
