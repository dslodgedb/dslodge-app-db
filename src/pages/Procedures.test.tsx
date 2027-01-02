// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const row = (audience: string, code: string, language: string, kind: string, position: number, over = {}) => ({ id: audience + code + language, audience, code, language, kind, position, extra: false, title: `${code} ${audience} ${language}`, moment: kind === "video" ? "Fixed times" : "", subtitle: "", steps: [], reminders: [], path: `${audience}/${language}/${code}.${kind === "video" ? "mp4" : "pdf"}`, seconds: kind === "video" ? 65 : null, bytes: 1, ...over });
const docs = (a: string, langs: string[]) => langs.flatMap((l) => [row(a, "HANDBOOK", l, "document", 1), row(a, "GUIDE", l, "document", 2)]);
const PORTER = [...docs("porter", ["en", "pt", "pl"]), row("porter", "P03", "en", "video", 3, { title: "Welfare Check", steps: ["Open the Handover", "Click the time"], reminders: ["Only if you did the round"] }), row("porter", "P04", "en", "video", 4, { title: "Check-In List" })];
const MANAGER = [...PORTER, ...docs("manager", ["en", "pt"]), row("manager", "M01", "en", "video", 1, { title: "Read the Home" })];
const OWNER = [...MANAGER, row("owner", "O01", "en", "video", 1, { title: "Look at the houses" })];

let data: unknown[] | null = PORTER;
let signed = 0;
let signFails = false;
const sign = vi.fn(async (path: string, _s: number) => (signFails ? { data: null, error: { message: "x" } } : { data: { signedUrl: `https://files.test/${path}?n=${++signed}` }, error: null }));
vi.mock("@/lib/supabase", () => ({
  supabase: {
    from: () => ({ select: () => ({ order: async () => (data ? { data, error: null } : { data: null, error: { message: "x" } }) }) }),
    storage: { from: (bucket: string) => ({ createSignedUrl: (p: string, s: number) => { expect(bucket).toBe("procedures"); return sign(p, s); } }) },
  },
}));

import { I18nProvider } from "@/i18n";
import { Procedures } from "./Procedures";

function Where() { return <output data-testid="url">{useLocation().search}</output>; }
const show = (search = "") => render(<I18nProvider><MemoryRouter initialEntries={[`/procedures${search}`]}><Procedures /><Where /></MemoryRouter></I18nProvider>);
const tabs = (name: string) => within(screen.getByRole("tablist", { name })).getAllByRole("tab").map((t) => t.textContent);
const tab = (name: string) => screen.getByRole("tab", { name });
const video = () => document.querySelector("video")!;
const openLesson = async (name: RegExp) => { fireEvent.click(await screen.findByRole("button", { name })); await waitFor(() => expect(video()).toBeTruthy()); };

beforeEach(() => { data = PORTER; signed = 0; signFails = false; sign.mockClear(); });
afterEach(() => { cleanup(); vi.useRealTimers(); });

describe("who sees what", () => {
  it("a house account sees the Porters' material, without the audience tabs", async () => {
    show("?for=manager");
    expect(await screen.findByRole("button", { name: /Welfare Check/ })).toBeTruthy();
    expect(screen.queryByRole("tablist", { name: "Material for" })).toBeNull();
  });
  it("the Manager gets two tabs and the Owner three", async () => {
    data = MANAGER; show(); await screen.findByRole("button", { name: /Welfare Check/ });
    expect(tabs("Material for")).toEqual(["Porters", "Manager"]);
    cleanup(); data = OWNER; show(); await screen.findByRole("button", { name: /Welfare Check/ });
    expect(tabs("Material for")).toEqual(["Porters", "Manager", "Owner"]);
  });
  it("the Owner's part has only lessons", async () => {
    data = OWNER; show("?for=owner");
    expect(await screen.findByRole("button", { name: /Look at the houses/ })).toBeTruthy();
    expect(screen.queryByText("Handbook and guide")).toBeNull();
    expect(screen.queryByRole("tablist", { name: "Language" })).toBeNull();
  });
});

describe("written material", () => {
  it("opens in English and changes only the documents with the language", async () => {
    show(); const before = (await screen.findAllByRole("button", { name: /Fixed|Check/ })).map((b) => b.textContent);
    expect(tabs("Language")).toEqual(["English", "Português", "Polski"]);
    await screen.findByRole("link", { name: /HANDBOOK porter en/ });
    fireEvent.click(tab("Polski"));
    const link = await screen.findByRole("link", { name: /HANDBOOK porter pl/ });
    expect(link.getAttribute("hreflang")).toBe("pl"); expect(link.getAttribute("lang")).toBe("pl");
    expect(screen.queryByRole("link", { name: /porter en/ })).toBeNull();
    expect(screen.getByTestId("url").textContent).toContain("lang=pl");
    expect(screen.getAllByRole("button", { name: /Fixed|Check/ }).map((b) => b.textContent)).toEqual(before);
  });
  it("falls back to English when the audience has no such language", async () => {
    data = MANAGER; show("?lang=pl"); await screen.findByRole("link", { name: /HANDBOOK porter pl/ });
    fireEvent.click(tab("Manager"));
    expect(await screen.findByRole("link", { name: /HANDBOOK manager en/ })).toBeTruthy();
    expect(tab("English").getAttribute("aria-selected")).toBe("true");
  });
  it("links are already signed, open in a new tab and are renewed before they expire", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true }); show();
    const link = () => screen.getByRole("link", { name: /HANDBOOK porter en/ });
    await waitFor(link); const first = link().getAttribute("href");
    expect(first).toMatch(/^https:\/\/files\.test\/porter\/en\/HANDBOOK\.pdf/);
    expect(link().getAttribute("target")).toBe("_blank"); expect(link().getAttribute("rel")).toContain("noopener");
    expect(sign).toHaveBeenCalledWith("porter/en/HANDBOOK.pdf", 3600);
    await act(async () => { await vi.advanceTimersByTimeAsync(51 * 60_000); });
    await waitFor(() => expect(link().getAttribute("href")).not.toBe(first));
  });
  it("says so when the files cannot be opened", async () => {
    signFails = true; show();
    expect(await screen.findByText(/files did not open/i)).toBeTruthy();
    signFails = false; fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByRole("link", { name: /HANDBOOK porter en/ })).toBeTruthy();
  });
});

describe("lessons", () => {
  it("a card opens the video with controls, the steps and what to remember", async () => {
    show(); await openLesson(/Welfare Check/);
    expect(video().controls).toBe(true); expect(video().getAttribute("src")).toMatch(/P03\.mp4/);
    const panel = screen.getByRole("region", { name: "Welfare Check" });
    expect(within(panel).getAllByRole("listitem").map((l) => l.textContent)).toEqual(["Open the Handover", "Click the time", "Only if you did the round"]);
    expect(within(panel).getByText("Remember")).toBeTruthy();
    expect(screen.getByTestId("url").textContent).toContain("open=P03");
  });
  it("opens from the address and closes again", async () => {
    show("?open=P03"); await waitFor(() => expect(video()).toBeTruthy());
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(video()).toBeNull(); expect(screen.getByTestId("url").textContent).not.toContain("open=");
  });
  it("an error asks for a new link once; the second one shows the message and Try again", async () => {
    show(); await openLesson(/Welfare Check/); const src = video().getAttribute("src");
    fireEvent.error(video()); await waitFor(() => expect(video().getAttribute("src")).not.toBe(src));
    fireEvent.error(video());
    expect(await screen.findByText(/video did not load/i)).toBeTruthy(); expect(video()).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(video()).toBeTruthy());
  });
  it("searches, and says when nothing matches", async () => {
    show(); const box = await screen.findByRole("searchbox", { name: "Search lessons" });
    fireEvent.change(box, { target: { value: "click time" } });
    expect(screen.getByRole("button", { name: /Welfare Check/ })).toBeTruthy(); expect(screen.queryByRole("button", { name: /Check-In List/ })).toBeNull();
    fireEvent.change(box, { target: { value: "zzz" } });
    expect(screen.getByText("No lesson matches this search.")).toBeTruthy();
    expect(screen.getByRole("link", { name: /HANDBOOK porter en/ })).toBeTruthy();
  });
});

it("a failed load can be tried again, and an empty list says so", async () => {
  data = null; show();
  fireEvent.click(await screen.findByRole("button", { name: "Try again" }).then((b) => { data = []; return b; }));
  expect(await screen.findByText("There is no material here yet.")).toBeTruthy();
});
