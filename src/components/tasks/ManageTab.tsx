import { useState } from "react";
import { useI18n } from "@/i18n";
import { supabase } from "@/lib/supabase";
import { errorKey } from "@/lib/errors";
import { pickTitle } from "@/lib/occurrences";
import { ReasonDialog } from "@/components/ReasonDialog";
import { RowMenu } from "@/components/residents/RowMenu";
import { Tabs } from "@/components/Tabs";
import { useToast } from "@/components/Toast";
import { dayName, ExtraTaskDialog, RecurringTaskDialog } from "./TaskDialogs";
import type { TaskShift, Template } from "./types";

/** Modelos recorrentes e novas tarefas: só a gestão. */
export function ManageTab({ lodgeId, templates, day, shift, onChanged }: { lodgeId: string; templates: Template[]; day: string; shift: TaskShift; onChanged: () => void }) {
  const { t, locale } = useI18n();
  const toast = useToast();
  const [only, setOnly] = useState<"all" | TaskShift>("all");
  const [open, setOpen] = useState<"recurring" | "extra" | null>(null);
  const [editing, setEditing] = useState<Template | null>(null);
  const [deleting, setDeleting] = useState<Template | null>(null);
  const shown = templates.filter((x) => only === "all" || x.shift === only);

  async function setActive(tpl: Template, active: boolean) {
    const { error } = await supabase.rpc("set_task_template_active", { p_id: tpl.id, p_active: active });
    if (error) return toast.error(t(errorKey(error)));
    toast.success(t(active ? "tasks.switchedOn" : "tasks.deactivated"));
    onChanged();
  }
  const saved = (text: string) => {
    setOpen(null);
    setEditing(null);
    toast.success(text);
    onChanged();
  };

  return (
    <>
      <div className="toolbar">
        <Tabs size="sm" label={t("tasks.shift")} value={only} onChange={(v) => setOnly(v as "all" | TaskShift)}
          items={[{ value: "all", label: t("app.all") }, { value: "day", label: t("tasks.shiftDay") }, { value: "night", label: t("tasks.shiftNight") }]} />
        <button className="primary" onClick={() => setOpen("recurring")}>{t("tasks.addRecurring")}</button>
        <button onClick={() => setOpen("extra")}>{t("tasks.addExtra")}</button>
      </div>
      {shown.length === 0 ? (
        <div className="card empty-state"><p className="muted">{t("tasks.noRecurring")}</p></div>
      ) : (
        <ul className="task-list manage-list">
          {shown.map((tpl) => {
            const title = pickTitle(tpl.title, locale);
            return (
              <li key={tpl.id} className={`task-item no-check${tpl.active ? "" : " is-done"}`}>
                <div className="task-main">
                  <span className="task-title">{title}</span>
                  <span className="task-meta">
                    {[t(tpl.shift === "day" ? "tasks.shiftDay" : "tasks.shiftNight"), tpl.weekdays?.length ? tpl.weekdays.map((d) => dayName(d, locale)).join(", ") : t("tasks.everyDay"),
                      tpl.suggested_time && t("tasks.suggested", { time: tpl.suggested_time })].filter(Boolean).join(" · ")}
                    {!tpl.active && <span className="tag tag-kind">{t("tasks.inactive")}</span>}
                  </span>
                </div>
                <div className="task-actions">
                  <RowMenu label={t("residents.moreFor", { name: title })} items={[
                    { key: "edit", label: t("tasks.edit"), onSelect: () => setEditing(tpl) },
                    { key: "switch", label: t(tpl.active ? "tasks.deactivate" : "tasks.switchOn"), onSelect: () => void setActive(tpl, !tpl.active) },
                    { key: "delete", label: t("app.delete"), danger: true, onSelect: () => setDeleting(tpl) },
                  ]} />
                </div>
              </li>
            );
          })}
        </ul>
      )}
      {(open === "recurring" || editing) && (
        <RecurringTaskDialog lodgeId={lodgeId} editing={editing ?? undefined} onClose={() => { setOpen(null); setEditing(null); }}
          onDone={() => saved(t(editing ? "tasks.updated" : "tasks.recurringSaved"))} />
      )}
      {open === "extra" && <ExtraTaskDialog lodgeId={lodgeId} day={day} shift={shift} onClose={() => setOpen(null)} onDone={() => saved(t("tasks.created"))} />}
      {deleting && (
        <ReasonDialog title={t("tasks.delete")} action={t("tasks.delete")} danger onClose={() => setDeleting(null)}
          body={<><p><strong>{pickTitle(deleting.title, locale)}</strong></p><p>{t("tasks.deleteBody")}</p></>}
          onConfirm={async (reason) => {
            const { error } = await supabase.rpc("delete_task_template", { p_id: deleting.id, p_reason: reason });
            if (error) return t(errorKey(error));
            setDeleting(null);
            toast.success(t("tasks.deleted"));
            onChanged();
            return null;
          }} />
      )}
    </>
  );
}
