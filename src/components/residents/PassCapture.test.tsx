// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const readPass = vi.fn();
vi.mock("@/lib/passReader", () => ({ readPass: (b: Blob) => readPass(b) }));
import { I18nProvider } from "@/i18n";
import { PassCapture } from "./PassCapture";

const ROWAN = { firstName: "Rowan", lastName: "Ellis", passId: "900123", dateOfBirth: "1986-05-08" };
const png = (name = "a.png") => new File(["x"], name, { type: "image/png" });
const clip = (files: File[], text = "") => ({ clipboardData: { files, getData: () => text } });
const revoke = vi.fn();
beforeEach(() => {
  let n = 0;
  URL.createObjectURL = vi.fn(() => `blob:${++n}`);
  URL.revokeObjectURL = revoke;
  readPass.mockResolvedValue({ ok: true, fields: ROWAN });
});
afterEach(() => { cleanup(); vi.clearAllMocks(); });
const show = (onRead = vi.fn(), disabled = false) => ({ onRead, ...render(<I18nProvider><PassCapture onRead={onRead} disabled={disabled} /></I18nProvider>) });

describe("PassCapture", () => {
  it("Ctrl+V sem clicar no botão lê a imagem e mostra o print", async () => {
    const { onRead } = show();
    fireEvent.paste(document, clip([png()]));
    expect(screen.getByText("Reading the screenshot…")).toBeTruthy();
    await waitFor(() => expect(onRead).toHaveBeenCalledWith(ROWAN));
    expect(screen.getByAltText("PASS screenshot").getAttribute("src")).toBe("blob:1");
    expect(screen.queryByText("Reading the screenshot…")).toBeNull();
  });
  it("colar texto não é com ele; texto com imagem dentro de um campo cola o texto", () => {
    show();
    expect(fireEvent.paste(document, clip([], "900123"))).toBe(true);
    const field = document.body.appendChild(document.createElement("input"));
    expect(fireEvent.paste(field, clip([png()], "900123"))).toBe(true);
    field.remove();
    expect(readPass).not.toHaveBeenCalled();
  });
  it("o botão abre a área; escolher e soltar um arquivo também leem", async () => {
    const { onRead, container } = show();
    fireEvent.click(screen.getByRole("button", { name: "Fill from PASS screenshot" }));
    expect(screen.getByText(/Press Ctrl\+V to paste the screenshot/)).toBeTruthy();
    fireEvent.change(container.querySelector("input[type=file]")!, { target: { files: [png()] } });
    await waitFor(() => expect(onRead).toHaveBeenCalledTimes(1));
    expect(fireEvent.drop(document, { dataTransfer: { files: [png()], types: ["Files"] } })).toBe(false); // o navegador não abre o arquivo
    await waitFor(() => expect(onRead).toHaveBeenCalledTimes(2));
  });
  it.each([
    ["not_pass", "This does not look like the PASS booking screen. Nothing was changed."],
    ["not_image", "Use an image file up to 10 MB."],
    ["reader_failed", "The reader is not available. Type the details in."],
  ])("%s: explica e não devolve nada", async (error, text) => {
    readPass.mockResolvedValue({ ok: false, error });
    const { onRead } = show();
    fireEvent.paste(document, clip([png()]));
    expect((await screen.findByRole("alert")).textContent).toBe(text);
    expect(onRead).not.toHaveBeenCalled();
    expect(screen.queryByAltText("PASS screenshot")).toBeNull();
  });
  it("dois prints seguidos: vale o último, mesmo que o primeiro termine depois", async () => {
    let first!: (r: unknown) => void;
    readPass.mockImplementation((f: File) => (f.name === "1.png" ? new Promise((r) => { first = r; }) : Promise.resolve({ ok: true, fields: ROWAN })));
    const { onRead } = show();
    fireEvent.paste(document, clip([png("1.png")]));
    fireEvent.paste(document, clip([png("2.png")]));
    await waitFor(() => expect(onRead).toHaveBeenCalledTimes(1));
    first({ ok: true, fields: { ...ROWAN, firstName: "Old" } });
    await new Promise((r) => setTimeout(r, 20));
    expect(onRead).toHaveBeenCalledTimes(1);
    expect(onRead).toHaveBeenCalledWith(ROWAN);
  });
  it("ao fechar, a imagem é descartada e uma leitura atrasada não devolve nada", async () => {
    const { onRead, unmount } = show();
    fireEvent.paste(document, clip([png()]));
    await waitFor(() => expect(onRead).toHaveBeenCalledTimes(1));
    fireEvent.paste(document, clip([png()]));
    unmount();
    await new Promise((r) => setTimeout(r, 20));
    expect(onRead).toHaveBeenCalledTimes(1);
    expect(revoke.mock.calls.flat().sort()).toEqual(["blob:1", "blob:2"]);
    fireEvent.paste(document, clip([png()]));
    expect(readPass).toHaveBeenCalledTimes(2);
  });
  it("desabilitado (salvando), ignora novos prints", () => {
    show(vi.fn(), true);
    fireEvent.paste(document, clip([png()]));
    expect(readPass).not.toHaveBeenCalled();
  });
});
