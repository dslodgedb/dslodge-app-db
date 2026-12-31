// @vitest-environment jsdom
// Datas DD/MM/YYYY e horas de 24 h, digitadas, iguais em qualquer navegador.
import { readFileSync, readdirSync } from "node:fs";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { I18nProvider } from "@/i18n";
import { DateInput } from "./DateInput";
import { DateTimeField } from "./DateTimeField";
import { DateTimeInput } from "./DateTimeInput";
import { Dialog } from "./Dialog";
import { TimeInput } from "./TimeInput";

afterEach(cleanup);
const seen = vi.fn(), sent = vi.fn();
function DayForm({ start = "", ...rest }: { start?: string; min?: string; max?: string }) {
  const [v, setV] = useState(start);
  return <I18nProvider><form onSubmit={(e) => { e.preventDefault(); sent(); }}>
    <label>Day<DateInput required value={v} onChange={(x) => { seen(x); setV(x); }} {...rest} /></label>
    <button>Save</button><button type="button" onClick={() => setV("")}>Clear</button><output>{v}</output>
  </form></I18nProvider>;
}
const field = (name = "Day") => screen.getAllByLabelText(new RegExp(`^${name}`))[0] as HTMLInputElement; // a mensagem de erro entra no texto do rótulo
const type = (el: HTMLInputElement, value: string) => fireEvent.change(el, { target: { value } });
const kept = () => document.querySelector("output")!.textContent;

it("shows and reads day/month/year", () => {
  render(<DayForm start="2026-05-04" />);
  expect(field().value).toBe("04/05/2026");
  type(field(), "05/04/2026");
  expect(kept()).toBe("2026-04-05");
});
it("an impossible date blocks the form and says Use DD/MM/YYYY", () => {
  sent.mockClear();
  render(<DayForm start="2026-05-04" />);
  type(field(), "31/02/2026");
  expect(kept()).toBe("");
  expect(field().value).toBe("31/02/2026");
  expect(field().validationMessage).toBe("Use DD/MM/YYYY");
  fireEvent.blur(field());
  expect(screen.getByRole("alert").textContent).toBe("Use DD/MM/YYYY");
  expect(field().getAttribute("aria-invalid")).toBe("true");
  fireEvent.click(screen.getByRole("button", { name: "Save" }));
  expect(sent).not.toHaveBeenCalled();
  type(field(), "28/02/2026");
  expect(screen.queryByRole("alert")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Save" }));
  expect(sent).toHaveBeenCalledOnce();
});
it("below min or above max is refused with the limit in the message", () => {
  render(<DayForm min="2026-05-04" max="2026-05-10" />);
  type(field(), "03/05/2026");
  expect([kept(), field().validationMessage]).toEqual(["", "Choose 04/05/2026 or later"]);
  type(field(), "11/05/2026");
  expect([kept(), field().validationMessage]).toEqual(["", "Choose 10/05/2026 or earlier"]);
  type(field(), "10/05/2026");
  expect([kept(), field().validationMessage]).toEqual(["2026-05-10", ""]);
});
it("the calendar button fills the field", () => {
  render(<DayForm />);
  const native = document.querySelector<HTMLInputElement>('input[type="date"]')!;
  const open = (native.showPicker = vi.fn());
  fireEvent.click(document.querySelector(".date-open")!);
  expect(open).toHaveBeenCalledOnce();
  type(native, "2026-12-28");
  expect(field().value).toBe("28/12/2026");
  expect(kept()).toBe("2026-12-28");
});
it("a number pad is enough: the slashes are added, and deleting one is allowed", () => {
  seen.mockClear();
  render(<DayForm />);
  for (const [typed, shown] of [["0", "0"], ["04", "04/"], ["04/0", "04/0"], ["04/05", "04/05/"], ["04/05//", "04/05/"], ["04/05/2026", "04/05/2026"]]) {
    type(field(), typed);
    expect(field().value).toBe(shown);
  }
  type(field(), "04/05/");
  type(field(), "04/05");
  expect(field().value).toBe("04/05");
  type(field(), "04052026");
  expect(field().value).toBe("04/05/2026");
  expect(seen.mock.calls.map((c) => c[0])).toEqual(["2026-05-04", "", "2026-05-04"]); // nada pela metade
});
it("typing a new day over the old one never passes through a wrong date", () => {
  seen.mockClear();
  render(<DayForm start="2026-05-04" />);
  type(field(), "1/05/2026"); // "04" selecionado, tecla 1
  expect(field().value).toBe("1/05/2026");
  type(field(), "14/05/2026");
  expect(field().value).toBe("14/05/2026");
  type(field(), "14/1/2026");
  expect(field().value).toBe("14/1/2026");
  type(field(), "14/12/2026");
  expect(seen.mock.calls.map((c) => c[0]).filter(Boolean)).toEqual(["2026-05-14", "2026-12-14"]);
});
it("a short date is completed on leaving the field or on Enter, and never saved half read", () => {
  render(<DayForm />);
  type(field(), "4/5/2026");
  expect(kept()).toBe("");
  expect(field().validationMessage).toBe("Use DD/MM/YYYY");
  fireEvent.blur(field());
  expect([field().value, kept(), field().validationMessage]).toEqual(["04/05/2026", "2026-05-04", ""]);
  expect(screen.queryByRole("alert")).toBeNull();
  type(field(), "6/5/2026");
  fireEvent.keyDown(field(), { key: "Enter" });
  expect([field().value, kept()]).toEqual(["06/05/2026", "2026-05-06"]);
});
it("typing a new hour over the old one never passes through a wrong hour", () => {
  const out = vi.fn();
  const Hour = () => { const [v, setV] = useState("19:00"); return <I18nProvider><label>Start<TimeInput value={v} onChange={(x) => { out(x); setV(x); }} /></label></I18nProvider>; };
  render(<Hour />);
  type(field("Start"), "0:00");
  expect(field("Start").value).toBe("0:00");
  type(field("Start"), "07:00");
  expect(out.mock.calls.map((c) => c[0]).filter(Boolean)).toEqual(["07:00"]);
});
it("a value cleared by the screen empties the field", () => {
  render(<DayForm start="2026-05-04" />);
  fireEvent.click(screen.getByRole("button", { name: "Clear" }));
  expect(field().value).toBe("");
});
it("the hour is 24-hour and an impossible one is refused", () => {
  const Hour = () => { const [v, setV] = useState("07:00"); return <I18nProvider><label>Start<TimeInput value={v} onChange={setV} /></label><output>{v}</output></I18nProvider>; };
  render(<Hour />);
  type(field("Start"), "19:00");
  expect(kept()).toBe("19:00");
  type(field("Start"), "25:00");
  expect([kept(), field("Start").validationMessage]).toEqual(["", "Use HH:MM, 24-hour clock"]);
  type(field("Start"), "1930");
  expect([kept(), field("Start").value]).toEqual(["19:30", "19:30"]);
});
it("date and time together are Dublin time; half a value is no value", () => {
  const got = vi.fn();
  const Both = () => { const [v, setV] = useState<Date | null>(new Date("2026-07-04T18:00:00Z")); return <I18nProvider><DateTimeInput aria-label="Seen at" value={v} onChange={(d) => { got(d?.toISOString() ?? null); setV(d); }} /></I18nProvider>; };
  render(<Both />);
  expect([field("Seen at").value, field("Seen at: time").value]).toEqual(["04/07/2026", "19:00"]);
  type(field("Seen at: time"), "2");
  type(field("Seen at: time"), "20:15");
  type(field("Seen at"), "05/07/2026");
  expect(got.mock.calls.map((c) => c[0])).toEqual([null, "2026-07-04T19:15:00.000Z", "2026-07-05T19:15:00.000Z"]);
});
it("half a time never turns into Now", () => {
  const got = vi.fn();
  const When = () => { const [v, setV] = useState<Date | null>(new Date("2026-12-28T12:00:00Z")); return <I18nProvider><DateTimeField label="handover.occurredAt" value={v} onChange={(d) => { got(d); setV(d); }} /></I18nProvider>; };
  render(<When />);
  type(field("Time of occurrence: time"), "12:0");
  expect(got).not.toHaveBeenCalled();
  expect(field("Time of occurrence: time").value).toBe("12:0");
  type(field("Time of occurrence: time"), "12:30");
  expect(got.mock.calls[0][0].toISOString()).toBe("2026-12-28T12:30:00.000Z");
});
it("a dialog without a form does not save while a date is wrong", () => {
  HTMLDialogElement.prototype.showModal = function () { this.setAttribute("open", ""); };
  HTMLDialogElement.prototype.close = function () { this.removeAttribute("open"); };
  const save = vi.fn(), other = vi.fn();
  const D = () => { const [v, setV] = useState(""); return <I18nProvider><Dialog title="Lock" onClose={() => {}} footer={<><button onClick={other}>Other</button><button className="primary" onClick={save}>Save</button></>}><label>From<DateInput value={v} onChange={setV} /></label></Dialog></I18nProvider>; };
  render(<D />);
  type(field("From"), "31/02/2026");
  fireEvent.click(screen.getByRole("button", { name: "Save" }));
  expect(save).not.toHaveBeenCalled();
  expect(screen.getByRole("alert").textContent).toBe("Use DD/MM/YYYY");
  fireEvent.click(screen.getByRole("button", { name: "Other" }));
  expect(other).toHaveBeenCalledOnce();
  type(field("From"), "28/02/2026");
  fireEvent.click(screen.getByRole("button", { name: "Save" }));
  expect(save).toHaveBeenCalledOnce();
});
it("no native date or time field is left outside the two components", () => {
  const files = (readdirSync("src", { recursive: true }) as string[]).filter((f) => f.endsWith(".tsx") && !f.includes(".test."));
  const native = files.filter((f) => /<input[^>]*type="(date|time|datetime-local)"/s.test(readFileSync(`src/${f}`, "utf8")));
  expect(native).toEqual(["components/DateInput.tsx"]);
});
