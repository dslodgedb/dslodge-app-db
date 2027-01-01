// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const person = { id: "r1", first_name: "Rowan", last_name: "Ellis", date_of_birth: "1986-05-08" as string | null, pass_id: "900123", notes: null };
const stay = (o = {}) => ({ id: "s1", lodge_id: "a", lodge_code: "AMIENS", bed_label: "1A", status: "active", admitted_at: "2027-01-02T23:30:00Z", ended_at: null, end_reason: null, out_reason: null, transfer_from_stay_id: null, ...o });
let answer: { data: unknown; error: unknown };
const rpc = vi.fn(async (_name: string, _args: unknown) => answer);
vi.mock("@/lib/supabase", () => ({ supabaseConfigured: true, supabase: { rpc: (n: string, a: unknown) => rpc(n, a) } }));
import { I18nProvider } from "@/i18n";
import { CheckInSheet } from "./CheckInSheet";

const print = vi.fn();
const set = (stays: unknown[], resident = person) => { answer = { data: { resident, stays }, error: null }; };
const show = () => render(<I18nProvider><MemoryRouter initialEntries={["/residents/r1/check-in-sheet"]}><Routes><Route path="/residents/:id/check-in-sheet" element={<CheckInSheet />} /></Routes></MemoryRouter></I18nProvider>);
const lines = (block: string) => Object.fromEntries([...document.querySelectorAll(`.${block} dt`)].map((x) => [x.textContent, x.nextElementSibling!.textContent]));
const value = (label: string) => lines("checkin-fields")[label];
const pairs = () => [...document.querySelectorAll(".receipt-sheet dt")].map((x) => [x.textContent, x.nextElementSibling!.textContent]);
beforeEach(() => { window.print = print; set([stay()]); });
afterEach(() => { cleanup(); vi.clearAllMocks(); });

describe("folha de Check-In", () => {
  it("Amiens: preenche os dados do residente e deixa o telefone em branco", async () => {
    show();
    await screen.findByText("New Resident Check-In Sheet");
    expect(rpc).toHaveBeenCalledWith("open_resident_profile", { p_resident: "r1" });
    expect(screen.queryByText("47/48 Amiens St")).toBeNull(); // o logo já diz a casa
    expect(["Resident", "Date of Birth", "PASS ID", "Room Number", "Date", "Contact Number"].map(value)).toEqual(["Rowan Ellis", "08/05/1986", "900123", "1A", "02/01/2027", ""]);
    expect(screen.getAllByRole("img")[0].getAttribute("src")).toBe("/logo.png");
    expect(document.querySelector(".print-page style")!.textContent).toContain("A4 portrait");
  });
  it("tudo o que se preenche à mão sai em branco", async () => {
    const { container } = show();
    await screen.findByText("New Resident Check-In Sheet");
    for (const text of ["DRHE Guideline Sheet", "DRHE Booklet Received", "Fire Evacuation Procedure", "47/48 Amiens House Rules and Accommodation Standards Policy",
      "Physical Disability", "Intellectual Disability", "Visual Difficulties", "Hearing Difficulties", "Towel", "Blanket", "Pillow", "Pillow Case", "Bed Sheet", "Mug"]) expect(screen.getByText(text)).toBeTruthy();
    const boxes = [...container.querySelectorAll(".checkin-box")];
    expect(boxes).toHaveLength(14);
    expect(boxes.every((b) => b.textContent === "")).toBe(true);
    expect(screen.getByText("Please sign below")).toBeTruthy();
    expect(lines("checkin-sign")).toEqual({ Resident: "", Staff: "" });
  });
  it("Connolly: mesmo modelo e mesmo logo, com as regras da própria casa", async () => {
    set([stay({ lodge_id: "c", lodge_code: "CONNOLLY", bed_label: "9A" })]);
    const { container } = show();
    expect((await screen.findAllByRole("img"))[0].getAttribute("src")).toBe("/logo.png");
    expect(screen.getByText("Connolly Lodge House Rules and Accommodation Standards Policy")).toBeTruthy();
    expect(container.querySelector(".checkin-sheet header")!.textContent).toBe("New Resident Check-In Sheet");
    expect(container.textContent).not.toMatch(/amiens/i);
  });
  it("troca de cama na mesma estadia: cama nova, data da entrada", async () => {
    set([stay({ status: "ended", ended_at: "2027-01-05T10:00:00Z", end_reason: "transfer" }), stay({ id: "s2", bed_label: "4C", admitted_at: "2027-01-05T10:00:00Z", transfer_from_stay_id: "s1" })]);
    show();
    await screen.findByText("New Resident Check-In Sheet");
    expect(value("Room Number")).toBe("4C");
    expect(pairs()[2]).toEqual(["Unit Number", "4C"]);
    expect(value("Date")).toBe("02/01/2027");
  });
  it("sem nascimento, a linha fica em branco", async () => {
    set([stay()], { ...person, date_of_birth: null });
    show();
    await screen.findByText("New Resident Check-In Sheet");
    expect(value("Date of Birth")).toBe("");
  });
  it("sem estadia atual ou com falha, explica e não imprime", async () => {
    set([stay({ status: "ended", ended_at: "2027-01-05T10:00:00Z", end_reason: "out" })]);
    show();
    expect(await screen.findByText("This resident has no current stay.")).toBeTruthy();
    cleanup();
    answer = { data: null, error: { message: "network" } };
    show();
    expect(await screen.findByRole("button")).toBeTruthy();
    await new Promise((r) => setTimeout(r, 450));
    expect(print).not.toHaveBeenCalled();
  });
  it("segunda folha: recibo das DRHE Guidelines, com casa, cama e nome; assinaturas e datas em branco", async () => {
    const { container } = show();
    await screen.findByText("Emergency Accommodation Guidelines for Service Users");
    expect(container.querySelectorAll(".print-page > .checkin-sheet, .print-page > .receipt-sheet")).toHaveLength(2);
    expect(container.querySelector(".receipt-sheet img")!.getAttribute("src")).toBe("/check-in/drhe-letterhead.jpg");
    expect(screen.getByText("I acknowledge receipt of one copy of the DRHE Emergency Accommodation Guidelines for Services Users booklet.")).toBeTruthy();
    expect(pairs()).toEqual([["Facility Name", "Amiens St 47/48 Hostel"], ["Facility Address", "Amiens St 47/48, D01 FN24, Dublin 1"], ["Unit Number", "1A"],
      ["Signed", ""], ["Date", ""], ["Print Name", "Rowan Ellis"], ["Signed on behalf of Service", ""], ["Date", ""], ["Print Name", ""]]);
  });
  it("segunda folha da Connolly: nome e endereço da casa", async () => {
    set([stay({ lodge_id: "c", lodge_code: "CONNOLLY", bed_label: "9A" })]);
    show();
    await screen.findByText("Emergency Accommodation Guidelines for Service Users");
    expect(pairs().slice(0, 3)).toEqual([["Facility Name", "Connolly Lodge"], ["Facility Address", "1-3 Buckingham Street Lower, Dublin, D01 AX06"], ["Unit Number", "9A"]]);
  });
  it("imprime uma vez só, depois do logo e do timbre (ou se falharem)", async () => {
    show();
    const [logo, letterhead] = await screen.findAllByRole("img");
    fireEvent.load(logo);
    await new Promise((r) => setTimeout(r, 450));
    expect(print).not.toHaveBeenCalled();
    fireEvent.error(letterhead);
    fireEvent.load(logo);
    await new Promise((r) => setTimeout(r, 450));
    expect(print).toHaveBeenCalledTimes(1);
  });
});
