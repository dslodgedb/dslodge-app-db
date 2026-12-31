import { useState, type FormEvent } from "react";
import { useI18n } from "@/i18n";
import { supabase } from "@/lib/supabase";
import { errorKey } from "@/lib/errors";
import { pickTitle } from "@/lib/occurrences";
import { staffName } from "@/lib/types";
import { useStaffList } from "@/lib/useStaffList";
import { DateInput } from "@/components/DateInput";
import { DateTimeInput } from "@/components/DateTimeInput";
import { Dialog, DialogCancel } from "@/components/Dialog";
import { Notice } from "@/components/Notice";
import { TimeInput } from "@/components/TimeInput";
import type { ShiftTask, TaskShift, Template } from "./types";

const WEEKDAYS = [1, 2, 3, 4, 5, 6, 7];
export const dayName = (d: number, locale: string) => new Intl.DateTimeFormat(locale, { weekday: "short", timeZone: "UTC" }).format(new Date(Date.UTC(2024, 0, d)));

/** Tarefa recorrente (modelo): vale para o turno nos dias da semana escolhidos (nenhum = todos os dias). */
export function RecurringTaskDialog({ lodgeId, editing, onClose, onDone }: { lodgeId: string; editing?: Template; onClose: () => void; onDone: () => void }) {
  const { t, locale } = useI18n();
  const [title, setTitle] = useState(editing ? pickTitle(editing.title, locale) : "");
  const [shift, setShift] = useState<TaskShift>(editing?.shift ?? "day");
  const [days, setDays] = useState<number[]>(editing?.weekdays ?? []);
  const [time, setTime] = useState(editing?.suggested_time ?? "");
  const [error, setError] = useState<string | null>(null);
  async function submit() {
    const { error: err } = editing
      ? await supabase.rpc("update_task_template", {
          p_id: editing.id, p_shift: shift, p_weekdays: days.length ? days : null, p_title: { "en-IE": title.trim() }, p_suggested_time: time || null,
        })
      : await supabase.rpc("create_task_template", {
          p_lodge: lodgeId, p_shift: shift, p_weekdays: days.length ? days : null, p_title: { "en-IE": title.trim() }, p_sort: 100, p_suggested_time: time || null,
        });
    if (err) return setError(t(errorKey(err)));
    onDone();
  }
  return (
    <Dialog title={t(editing ? "tasks.editRecurring" : "tasks.addRecurring")} onClose={onClose} footer={<><DialogCancel>{t("app.cancel")}</DialogCancel><button className="primary" disabled={!title.trim()} onClick={() => void submit()}>{t("app.save")}</button></>}>
      <div className="form">
        <label>{t("tasks.extraTitle")}<input value={title} onChange={(e) => setTitle(e.target.value)} autoFocus /></label>
        <div className="form-grid">
          <label>
            {t("tasks.shift")}
            <select value={shift} onChange={(e) => setShift(e.target.value as TaskShift)}>
              <option value="day">{t("tasks.day")}</option>
              <option value="night">{t("tasks.night")}</option>
            </select>
          </label>
          <label>{t("tasks.suggestedTime")} <small>({t("app.optional")})</small><TimeInput value={time} onChange={setTime} /></label>
        </div>
        <fieldset className="chip-row">
          <legend className="small-text muted">{t("tasks.weekdays")}</legend>
          {WEEKDAYS.map((d) => (
            <button key={d} type="button" className={`chip${days.includes(d) ? " is-on" : ""}`} aria-pressed={days.includes(d)}
              onClick={() => setDays((x) => (x.includes(d) ? x.filter((y) => y !== d) : [...x, d].sort()))}>{dayName(d, locale)}</button>
          ))}
        </fieldset>
        <p className="hint">{t("tasks.weekdaysHint")}</p>
        <Notice kind="error">{error}</Notice>
      </div>
    </Dialog>
  );
}

/** Tarefa avulsa: ao criar, pergunta o dia e o turno; ao editar, eles não mudam. */
export function ExtraTaskDialog({ lodgeId, day: initialDay, shift: initialShift, editing, onClose, onDone }: { lodgeId: string; day: string; shift: TaskShift; editing?: Pick<ShiftTask, "task_id" | "title" | "staff_id" | "due_at">; onClose: () => void; onDone: () => void }) {
  const { t, locale } = useI18n();
  const staffList = useStaffList();
  const [title, setTitle] = useState(editing ? pickTitle(editing.title, locale) : "");
  const [day, setDay] = useState(initialDay);
  const [shift, setShift] = useState<TaskShift>(initialShift);
  const [staffId, setStaffId] = useState(editing?.staff_id ?? "");
  const [due, setDue] = useState<Date | null>(editing?.due_at ? new Date(editing.due_at) : null);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    const { error: err } = editing
      ? await supabase.rpc("update_extra_task", { p_id: editing.task_id, p_staff: staffId || null, p_title: title.trim(), p_due_at: due ? due.toISOString() : null })
      : await supabase.rpc("create_extra_task", {
          p_lodge: lodgeId,
          p_day: day,
          p_shift: shift,
          p_staff: staffId || null,
          p_title: title,
          p_due_at: due ? due.toISOString() : null,
        });
    if (err) return setError(t(errorKey(err)));
    onDone();
  }

  return (
    <Dialog
      title={t(editing ? "tasks.editExtra" : "tasks.addExtra")}
      onClose={onClose}
      footer={
        <>
          <DialogCancel>{t("app.cancel")}</DialogCancel>
          <button type="submit" form="extra-form" className="primary" disabled={!title.trim() || !day}>{t("app.save")}</button>
        </>
      }
    >
      <form id="extra-form" className="form" onSubmit={submit}>
        <label>
          {t("tasks.extraTitle")}
          <input required value={title} onChange={(e) => setTitle(e.target.value)} autoFocus />
        </label>
        {!editing && (
          <div className="form-grid">
            <label>{t("tasks.taskDay")}<DateInput required value={day} onChange={setDay} /></label>
            <label>
              {t("tasks.shift")}
              <select value={shift} onChange={(e) => setShift(e.target.value as TaskShift)}>
                <option value="day">{t("tasks.day")}</option>
                <option value="night">{t("tasks.night")}</option>
              </select>
            </label>
          </div>
        )}
        <label>
          {t("tasks.extraFor")}
          <select value={staffId} onChange={(e) => setStaffId(e.target.value)}>
            <option value="">{t("tasks.wholeShift")}</option>
            {staffList.filter((s) => s.role !== "station").map((s) => <option key={s.id} value={s.id}>{staffName(s)}</option>)}
          </select>
        </label>
        <label>
          {t("tasks.dueAt")} <small>({t("app.optional")})</small>
          <DateTimeInput value={due} onChange={setDue} />
        </label>
        <Notice kind="error">{error}</Notice>
      </form>
    </Dialog>
  );
}
