// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

let management = false;
let notices: unknown[] = [];
let broken = false;
const rpc = vi.fn(async (_n: string, _a?: unknown) => ({ data: "new-id", error: null }));
function query(result: unknown) {
  const q: Record<string, unknown> = {};
  for (const m of ["select", "order", "limit", "eq"]) q[m] = () => q;
  q.then = (resolve: (v: unknown) => void) => resolve(broken ? { data: null, error: { message: "network" } } : { data: result, error: null });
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
import { parseNotice } from "@/lib/noticeText";
import { NoticeBoard } from "./NoticeBoard";

beforeAll(() => {
  HTMLDialogElement.prototype.showModal = function () { this.setAttribute("open", ""); };
  HTMLDialogElement.prototype.close = function () { this.removeAttribute("open"); };
});
beforeEach(() => {
  management = false;
  broken = false;
  notices = [
    { id: "n1", body: "Fire drill on Friday at 11:00.", lodge_id: null, created_at: "2026-11-30T15:20:00Z", expires_at: null },
    { id: "n2", body: "Boiler service at Amiens on Monday.", lodge_id: "a", created_at: "2026-11-29T10:00:00Z", expires_at: null },
  ];
});
afterEach(() => { cleanup(); rpc.mockClear(); });
const show = (p: { lodgeId?: string; readOnly?: boolean; newSignal?: number } = {}) => render(<I18nProvider><NoticeBoard {...p} /></I18nProvider>);

const choose = async (name: "Edit" | "Remove") => { fireEvent.click(await screen.findByRole("button", { name: "Notice actions" })); fireEvent.click(screen.getByRole("menuitem", { name })); };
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
    fireEvent.click(within(d).getByRole("button", { name: "Publish notice" }));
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
  it("aviso novo abre com o cursor no título; ao editar, no texto; nunca no botão de fechar", async () => {
    management = true;
    show();
    fireEvent.click(await screen.findByRole("button", { name: "New Notice" }));
    expect(screen.getByRole("textbox", { name: /^Title/ }).hasAttribute("autofocus")).toBe(true);
    expect(screen.getByRole("textbox", { name: "Notice" }).hasAttribute("autofocus")).toBe(false);
    cleanup();
    show();
    await choose("Edit");
    expect(screen.getByRole("textbox", { name: "Notice" }).hasAttribute("autofocus")).toBe(true);
  });
  it("a primeira linha é o título do cartão; aviso de uma linha só não tem título", async () => {
    notices = [{ id: "n1", body: "New linen delivery time\nCollect clean linen at the office.", lodge_id: null, created_at: "2026-11-30T15:20:00Z", expires_at: null }];
    show();
    expect(await screen.findByRole("heading", { level: 3, name: "New linen delivery time" })).toBeTruthy();
    expect(screen.getByText("Collect clean linen at the office.")).toBeTruthy();
    cleanup();
    notices = [{ id: "n1", body: "Fire drill on Friday.", lodge_id: null, created_at: "2026-11-30T15:20:00Z", expires_at: null }];
    show();
    await screen.findByText("Fire drill on Friday.");
    expect(screen.queryByRole("heading", { level: 3 })).toBeNull();
  });
  it("selo New só nas primeiras 24 horas", async () => {
    const at = (h: number) => new Date(Date.now() - h * 3_600_000).toISOString();
    notices = [{ id: "n1", body: "Fresh", lodge_id: null, created_at: at(2), expires_at: null }, { id: "n2", body: "Old", lodge_id: null, created_at: at(30), expires_at: null }];
    show();
    await screen.findByText("Fresh");
    expect(screen.getByText("New")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Next notice" }));
    expect(screen.queryByText("New")).toBeNull();
  });
  it("prévia ao vivo mostra título, texto formatado e casa; publica o título na primeira linha", async () => {
    management = true;
    show();
    fireEvent.click(await screen.findByRole("button", { name: "New Notice" }));
    const d = screen.getByRole("dialog"), preview = within(d).getByRole("region", { name: "Live preview" });
    fireEvent.change(within(d).getByRole("textbox", { name: /^Title/ }), { target: { value: "Linen [b] time" } });
    type(d, "Collect at 10:00.");
    fireEvent.change(within(d).getByLabelText("For"), { target: { value: "a" } });
    expect(within(preview).getByRole("heading", { name: "Linen [b] time" })).toBeTruthy();
    expect(within(preview).getByText("Collect at 10:00.")).toBeTruthy();
    expect(within(preview).getByText("Amiens")).toBeTruthy();
    fireEvent.click(within(d).getByRole("button", { name: "Publish notice" }));
    await waitFor(() => expect(rpc).toHaveBeenCalled());
    const { p_body } = rpc.mock.calls[0][1] as { p_body: string };
    expect(parseNotice(p_body).map((r) => r.text).join("")).toBe("Linen [b] time\nCollect at 10:00.");
  });
  it("só o título, sem texto, não publica", async () => {
    management = true;
    show();
    fireEvent.click(await screen.findByRole("button", { name: "New Notice" }));
    const d = screen.getByRole("dialog");
    fireEvent.change(within(d).getByRole("textbox", { name: /^Title/ }), { target: { value: "Linen" } });
    expect((within(d).getByRole("button", { name: "Publish notice" }) as HTMLButtonElement).disabled).toBe(true);
  });
  it("editar separa o título do texto e guarda os dois; primeira linha colorida continua no texto", async () => {
    management = true;
    notices = [{ id: "n1", body: "Linen\n[b]Collect[/] at 10:00.", lodge_id: null, created_at: "2026-11-30T15:20:00Z", expires_at: null }];
    show();
    await choose("Edit");
    let d = screen.getByRole("dialog");
    const title = within(d).getByRole("textbox", { name: /^Title/ }) as HTMLInputElement;
    expect(title.value).toBe("Linen");
    expect(within(d).getByRole("textbox", { name: "Notice" }).textContent).toBe("Collect at 10:00.");
    fireEvent.change(title, { target: { value: "Linen time" } });
    fireEvent.click(within(d).getByRole("button", { name: "Save" }));
    await waitFor(() => expect(rpc).toHaveBeenCalledWith("edit_notice", { p_id: "n1", p_body: "Linen time\n[b]Collect[/] at 10:00." }));
    cleanup();
    notices = [{ id: "n1", body: "[red]Linen[/]\nCollect", lodge_id: null, created_at: "2026-11-30T15:20:00Z", expires_at: null }];
    show();
    await choose("Edit");
    d = screen.getByRole("dialog");
    expect((within(d).getByRole("textbox", { name: /^Title/ }) as HTMLInputElement).value).toBe("");
    expect(within(d).getByRole("textbox", { name: "Notice" }).textContent).toBe("Linen\nCollect");
  });
  it("colar traz só texto; Ctrl+Z desfaz; vazio ou longo demais não publica", async () => {
    management = true;
    show();
    fireEvent.click(await screen.findByRole("button", { name: "New Notice" }));
    const d = screen.getByRole("dialog"), post = within(d).getByRole("button", { name: "Publish notice" }) as HTMLButtonElement;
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
    expect(screen.getAllByText(/Management/).length).toBeGreaterThanOrEqual(1);
    expect(screen.queryByRole("button", { name: "New Notice" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Notice actions" })).toBeNull();
  });
  it("conta da casa sem avisos vê No active notices", async () => {
    notices = [];
    show();
    expect(await screen.findByText("No active notices")).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Notice Board" })).toBeTruthy();
  });
  it("falha ao carregar diz que não carregou e oferece tentar de novo", async () => {
    broken = true;
    show();
    expect(await screen.findByText(/could not be loaded/)).toBeTruthy();
    expect(screen.queryByText("No active notices")).toBeNull();
    broken = false;
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText("Fire drill on Friday at 11:00.")).toBeTruthy();
  });
  it("falha ao atualizar mantém os avisos já mostrados", async () => {
    show();
    await screen.findByText("Fire drill on Friday at 11:00.");
    broken = true;
    fireEvent(window, new Event("focus"));
    expect(await screen.findByText(/could not be refreshed/)).toBeTruthy();
    expect(screen.getByText("Fire drill on Friday at 11:00.")).toBeTruthy();
  });
  it("Manage notices abre a lista completa; o Admin ainda tem Edit e Remove", async () => {
    management = true;
    show();
    fireEvent.click(await screen.findByRole("button", { name: "Manage notices" }));
    const d = screen.getByRole("dialog");
    expect(within(d).getByText("Boiler service at Amiens on Monday.")).toBeTruthy();
    expect(within(d).getAllByRole("button", { name: "Edit" })).toHaveLength(2);
    expect(within(d).getAllByRole("button", { name: "Remove" })).toHaveLength(2);
  });
  it("seta do teclado no editor não troca o aviso", async () => {
    management = true;
    show();
    fireEvent.click(await screen.findByRole("button", { name: "New Notice" }));
    fireEvent.keyDown(within(screen.getByRole("dialog")).getByRole("textbox", { name: "Notice" }), { key: "ArrowRight" });
    expect(screen.getByText("Fire drill on Friday at 11:00.")).toBeTruthy();
    expect(screen.getByText("1 of 2")).toBeTruthy();
  });
  it("View details opens the full text and returns to the same notice", async () => {
    const h = vi.spyOn(HTMLElement.prototype, "scrollHeight", "get").mockReturnValue(300);
    show();
    fireEvent.click(await screen.findByRole("button", { name: "Next notice" }));
    fireEvent.click(screen.getByRole("button", { name: "View details" }));
    expect(within(screen.getByRole("dialog")).getByText("Boiler service at Amiens on Monday.")).toBeTruthy();
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "×" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(screen.getByText("2 of 2")).toBeTruthy();
    h.mockRestore();
  });
  it("na prévia de uma casa: só os avisos dela e os comuns, sem botões de edição", async () => {
    management = true;
    show({ lodgeId: "c", readOnly: true });
    expect(await screen.findByText("Fire drill on Friday at 11:00.")).toBeTruthy();
    expect(screen.queryByText("1 of 2")).toBeNull();
    expect(screen.queryByRole("button", { name: /New Notice|Notice actions|Manage/ })).toBeNull();
  });
  it("o Admin publica um aviso para as duas casas", async () => {
    management = true;
    show();
    fireEvent.click(await screen.findByRole("button", { name: "New Notice" }));
    const d = screen.getByRole("dialog");
    type(d, "Team meeting on Wednesday at 14:00.");
    fireEvent.click(within(d).getByRole("button", { name: "Publish notice" }));
    await waitFor(() => expect(rpc).toHaveBeenCalledWith("post_notice", { p_body: "Team meeting on Wednesday at 14:00.", p_lodge: null, p_expires_at: null }));
  });
  it("o Admin escolhe uma casa só e remove um aviso", async () => {
    management = true;
    show();
    fireEvent.click(await screen.findByRole("button", { name: "New Notice" }));
    const d = screen.getByRole("dialog");
    type(d, "Connolly: lift out of service.");
    fireEvent.change(within(d).getByLabelText("For"), { target: { value: "c" } });
    fireEvent.click(within(d).getByRole("button", { name: "Publish notice" }));
    await waitFor(() => expect(rpc).toHaveBeenCalledWith("post_notice", { p_body: "Connolly: lift out of service.", p_lodge: "c", p_expires_at: null }));
    await choose("Remove");
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Remove notice" }));
    await waitFor(() => expect(rpc).toHaveBeenCalledWith("remove_notice", { p_id: "n1" }));
  });
  it("title, 1 of 3 and Manage notices share the header row; the house sees View all", async () => {
    management = true;
    show();
    await screen.findByText("1 of 2");
    expect(document.querySelector(".notice-head")!.textContent).toContain("Notice Board1 of 2Manage notices");
    cleanup(); management = false; show();
    await screen.findByText("1 of 2");
    expect(document.querySelector(".notice-head")!.textContent).toBe("Notice Board1 of 2View all");
  });
  it("with one notice only management keeps the list button, to edit it", async () => {
    notices = notices.slice(0, 1);
    management = true; show();
    expect(await screen.findByRole("button", { name: "Manage notices" })).toBeTruthy();
    cleanup(); management = false; show();
    await screen.findByText("Fire drill on Friday at 11:00.");
    expect(screen.queryByRole("button")).toBeNull();
  });
  it("the page title button opens the editor and the board has no second one", async () => {
    management = true;
    const { rerender } = show({ newSignal: 0 });
    await screen.findByText("1 of 2");
    expect(screen.queryByRole("button", { name: "New Notice" })).toBeNull();
    expect(screen.queryByRole("dialog")).toBeNull();
    rerender(<I18nProvider><NoticeBoard newSignal={1} /></I18nProvider>);
    expect(within(screen.getByRole("dialog")).getByRole("button", { name: "Publish notice" })).toBeTruthy();
  });
});
