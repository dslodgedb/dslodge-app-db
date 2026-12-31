import { Check } from "lucide-react";
import { LoadFailed } from "@/components/LoadFailed";
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { FilterBar } from "@/components/FilterBar";
import { matchesText, type FilterDef } from "@/lib/filters";
import { useUrlFilters } from "@/lib/useUrlFilters";
import { useAuth } from "@/auth/AuthProvider";
import { useI18n, type MessageKey } from "@/i18n";
import { supabase } from "@/lib/supabase";
import { errorKey } from "@/lib/errors";
import { formatDateTime } from "@/lib/time";
import { staffName } from "@/lib/types";
import { useLatestRequest } from "@/lib/useLatestRequest";
import { useStaffList } from "@/lib/useStaffList";
import { DateTimeInput } from "@/components/DateTimeInput";
import { Dialog, DialogCancel } from "@/components/Dialog";
import { LodgeTabs } from "@/components/LodgeTabs";
import { useLodgeState } from "@/lib/activeLodge";
import { MaintenanceDialog, PRIORITY_LABEL, type Priority } from "@/components/MaintenanceDialog";
import { Notice } from "@/components/Notice";
import { ReasonDialog } from "@/components/ReasonDialog";
import { RowMenu } from "@/components/residents/RowMenu";
import { Skeleton } from "@/components/Skeleton";
import { StepRuler } from "@/components/StepRuler";
import { maintenanceSteps } from "@/lib/processSteps";
import { Tabs } from "@/components/Tabs";
import { useToast } from "@/components/Toast";

export type TicketStatus = "open" | "in_progress" | "on_hold" | "resolved" | "reopened" | "cancelled";
export type Ticket = {
  id: string;
  lodge_id: string;
  location: string;
  description: string;
  priority: Priority;
  status: TicketStatus;
  deadline_at: string;
  created_at: string;
  created_by: string;
  resolved_at: string | null;
  overdue: boolean;
};
type Event = { id: number; kind: "created" | "status" | "deadline" | "note" | "priority" | "edited" | "cancelled"; from_value: string | null; to_value: string | null; note: string | null; staff_id: string | null; at: string };

export const STATUS_LABEL: Record<TicketStatus, MessageKey> = {
  open: "maintenance.s_open",
  in_progress: "maintenance.s_in_progress",
  on_hold: "maintenance.s_on_hold",
  resolved: "maintenance.s_resolved",
  reopened: "maintenance.s_reopened",
  cancelled: "maintenance.s_cancelled",
};
type TicketTab = "open" | "resolved" | "cancelled";
const tabOf = (s: TicketStatus): TicketTab => (s === "resolved" || s === "cancelled" ? s : "open");

/** Manutenção (s.7): chamados simples de abrir e resolver, prazo por prioridade, histórico. */
export function Maintenance() {
  const { t, locale } = useI18n();
  const { canWriteLodge, isManagement, isStation, post } = useAuth();
  const toast = useToast();
  const [lodgeId, setLodgeId] = useLodgeState();
  const [tab, setTab] = useState<TicketTab>("open");
  const [tickets, setTickets] = useState<Ticket[] | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [creating, setCreating] = useState(false);
  const [selected, setSelected] = useState<Ticket | null>(null);
  const [editing, setEditing] = useState<Ticket | null>(null);
  const [ending, setEnding] = useState<{ ticket: Ticket; how: "cancel" | "delete" } | null>(null);
  const begin = useLatestRequest();

  const load = useCallback(async () => {
    const isLatest = begin();
    setTickets(null);
    setLoadFailed(false);
    const { data, error } = await supabase.rpc("maintenance_list", { p_lodge: lodgeId });
    if (!isLatest()) return;
    if (error) return setLoadFailed(true);
    setTickets((data ?? []) as Ticket[]);
  }, [lodgeId, begin]);

  useEffect(() => {
    void load();
  }, [load]);

  const filterDefs: FilterDef[] = useMemo(() => [
    { key: "q", label: t("filters.search"), type: "search" },
    { key: "priority", label: t("filters.priority"), type: "select", primary: true, options: (["urgent", "normal", "low"] as const).map((k) => ({ value: k, label: t(PRIORITY_LABEL[k]) })) },
    { key: "overdue", label: t("maintenance.overdue"), type: "select", options: [{ value: "1", label: t("maintenance.overdue") }] },
    { key: "from", label: t("filters.from"), type: "date" },
    { key: "to", label: t("filters.to"), type: "date" },
  ], [t]);
  const { values: fv, set: setFilters, clear: clearFilters } = useUrlFilters(filterDefs);
  const filtering = Object.keys(fv).length > 0;
  const list = (tickets ?? [])
    .filter((x) => tabOf(x.status) === tab)
    .filter((x) => matchesText([x.location, x.description], fv.q ?? ""))
    .filter((x) => !fv.priority || x.priority === fv.priority)
    .filter((x) => fv.overdue !== "1" || x.overdue)
    .filter((x) => (!fv.from || x.created_at.slice(0, 10) >= fv.from) && (!fv.to || x.created_at.slice(0, 10) <= fv.to));
  // Vencidas, depois urgentes, depois o prazo mais próximo; as resolvidas seguem a ordem do banco.
  const rank = { urgent: 0, normal: 1, low: 2 };
  if (tab === "open") list.sort((a, b) => Number(b.overdue) - Number(a.overdue) || rank[a.priority] - rank[b.priority] || a.deadline_at.localeCompare(b.deadline_at));

  async function setStatus(ticket: Ticket, status: "resolved" | "reopened") {
    const { error } = await supabase.rpc("maintenance_set_status", { p_ticket: ticket.id, p_status: status, p_deadline: null, p_note: null });
    if (error) return toast.error(t(errorKey(error)));
    toast.success(t(status === "reopened" ? "maintenance.reopened" : "maintenance.updated"));
    await load();
  }
  const canWrite = canWriteLodge(lodgeId);
  const canResolve = isManagement || isStation || (post?.function === "office" && post.lodge_id === lodgeId);
  const menu = (x: Ticket) => {
    const at = tabOf(x.status);
    return [
      ...(canWrite && at !== "cancelled" ? [{ key: "edit", label: t("app.edit"), onSelect: () => setEditing(x) }] : []),
      ...(canResolve && at === "open" ? [{ key: "resolve", label: t("maintenance.resolve"), onSelect: () => void setStatus(x, "resolved") }] : []),
      ...(canWrite && at === "open" ? [{ key: "cancel", label: t("maintenance.cancel"), onSelect: () => setEnding({ ticket: x, how: "cancel" }) }] : []),
      ...(isManagement && at === "cancelled" ? [{ key: "reopen", label: t("maintenance.reopen"), onSelect: () => void setStatus(x, "reopened") }] : []),
      ...(isManagement ? [{ key: "delete", label: t("app.delete"), danger: true, onSelect: () => setEnding({ ticket: x, how: "delete" }) }] : []),
    ];
  };

  return (
    <section className="page">
      <header className="page-header">
        <h1>{t("maintenance.title")}</h1>
        <LodgeTabs value={lodgeId} onChange={setLodgeId} />
      </header>
      <div className="toolbar">
        <Tabs
          size="sm"
          label={t("maintenance.title")}
          value={tab}
          onChange={(v) => setTab(v as TicketTab)}
          items={[
            { value: "open", label: t("maintenance.openTab") },
            { value: "resolved", label: t("maintenance.resolvedTab") },
            { value: "cancelled", label: t("maintenance.cancelledTab") },
          ]}
        />
        {canWrite && <button className="primary" onClick={() => setCreating(true)}>{t("maintenance.new")}</button>}
      </div>
      <FilterBar defs={filterDefs} values={fv} onChange={setFilters} onClear={clearFilters} count={filtering && tickets ? list.length : undefined} />

      {loadFailed ? (
        <LoadFailed text={t("maintenance.loadFailed")} onRetry={() => load()} />
      ) : tickets === null ? (
        <div className="card"><Skeleton rows={5} label={t("app.loading")} /></div>
      ) : list.length === 0 ? (
        <div className="card empty-state"><p className="muted">{t("maintenance.empty")}</p></div>
      ) : (
        <ul className="ticket-list">
          {list.map((x) => {
            const items = menu(x);
            return (
            <li key={x.id}>
              <div className={`ticket prio-${x.priority}${x.overdue ? " is-overdue" : ""}`}>
                <span className="ticket-prio">{t(PRIORITY_LABEL[x.priority])}</span>
                <button type="button" className="ticket-open" onClick={() => setSelected(x)}><strong>{x.location}</strong></button>
                <TicketText text={x.description} />
                <span className="ticket-state">
                  {x.overdue && <span className="tag tag-danger">{t("maintenance.overdue")}</span>}
                  <span className={`tag${x.status === "resolved" ? " tag-ok" : ""}`}>{t(STATUS_LABEL[x.status])}</span>
                </span>
                <span className="ticket-deadline"><small className="muted">{t("maintenance.deadline")}</small> {formatDateTime(x.deadline_at, locale)}</span>
                <span className="ticket-menu">{items.length > 0 && <RowMenu label={t("residents.moreFor", { name: x.location })} items={items} />}</span>
              </div>
            </li>
            );
          })}
        </ul>
      )}

      {creating && (
        <MaintenanceDialog
          lodgeId={lodgeId}
          onClose={() => setCreating(false)}
          onDone={() => {
            setCreating(false);
            toast.success(t("maintenance.created"));
            void load();
          }}
        />
      )}
      {selected && (
        <TicketDialog
          ticket={selected}
          onClose={() => setSelected(null)}
          onDone={() => {
            setSelected(null);
            toast.success(t("maintenance.updated"));
            void load();
          }}
        />
      )}
      {editing && (
        <EditTicket
          ticket={editing}
          onClose={() => setEditing(null)}
          onDone={() => {
            setEditing(null);
            toast.success(t("maintenance.updated"));
            void load();
          }}
        />
      )}
      {ending && (
        <ReasonDialog
          title={t(`maintenance.${ending.how}`)}
          action={t(`maintenance.${ending.how}`)}
          danger={ending.how === "delete"}
          body={<><p><strong>{ending.ticket.location}</strong> · {ending.ticket.description}</p><p>{t(`maintenance.${ending.how}Body`)}</p></>}
          onClose={() => setEnding(null)}
          onConfirm={async (reason) => {
            const { error } = await supabase.rpc(`${ending.how}_maintenance`, { p_ticket: ending.ticket.id, p_reason: reason });
            if (error) return t(errorKey(error));
            toast.success(t(ending.how === "cancel" ? "maintenance.cancelled" : "maintenance.deleted"));
            setEnding(null);
            void load();
            return null;
          }}
        />
      )}
    </section>
  );
}

function EditTicket({ ticket, onClose, onDone }: { ticket: Ticket; onClose: () => void; onDone: () => void }) {
  const { t } = useI18n();
  const [location, setLocation] = useState(ticket.location);
  const [description, setDescription] = useState(ticket.description);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    const { error: err } = await supabase.rpc("update_maintenance", { p_ticket: ticket.id, p_location: location, p_description: description });
    setBusy(false);
    if (err) return setError(t(errorKey(err)));
    onDone();
  }
  return (
    <Dialog
      title={t("maintenance.editTitle")}
      onClose={onClose}
      footer={
        <>
          <DialogCancel>{t("app.cancel")}</DialogCancel>
          <button type="submit" form="ticket-edit" className="primary" disabled={busy || !location.trim() || !description.trim()}>{t("app.save")}</button>
        </>
      }
    >
      <form id="ticket-edit" className="form" onSubmit={submit}>
        <label>{t("maintenance.location")}<input required value={location} onChange={(e) => setLocation(e.target.value)} autoFocus /></label>
        <label>{t("maintenance.description")}<textarea required rows={4} value={description} onChange={(e) => setDescription(e.target.value)} /></label>
        <Notice kind="error">{error}</Notice>
      </form>
    </Dialog>
  );
}

/** Duas linhas; "Show more" só quando o texto não coube. */
function TicketText({ text }: { text: string }) {
  const { t } = useI18n();
  const ref = useRef<HTMLParagraphElement>(null);
  const [cut, setCut] = useState(false);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el || open) return;
    const measure = () => setCut(el.scrollHeight > el.clientHeight + 1);
    measure();
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  }, [text, open]);
  return (
    <div className="ticket-desc">
      <p ref={ref} className={`ticket-text${open ? " is-open" : ""}`}>{text}</p>
      {(cut || open) && <button type="button" className="link-button" aria-expanded={open} onClick={() => setOpen(!open)}>{t(open ? "app.showLess" : "app.showMore")}</button>}
    </div>
  );
}

export function TicketDialog({ ticket, onClose, onDone }: { ticket: Ticket; onClose: () => void; onDone: () => void }) {
  const { t, locale } = useI18n();
  const { isManagement: management, isStation, post } = useAuth();
  const staffList = useStaffList();
  const [events, setEvents] = useState<Event[] | null>(null);
  const [historyFailed, setHistoryFailed] = useState(false);
  const [status, setStatus] = useState<TicketStatus>(ticket.status);
  const [priority, setPriority] = useState<Priority>(ticket.priority);
  const [deadline, setDeadline] = useState<Date | null>(new Date(ticket.deadline_at));
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  // Cancelado só mostra o que houve; para mexer, Reopen no menu.
  const closed = ticket.status === "cancelled";
  const isManagement = management && !closed;
  const canResolve = isManagement || (!closed && (isStation || (post?.function === "office" && post.lodge_id === ticket.lodge_id)));

  useEffect(() => {
    void supabase
      .from("maintenance_events")
      .select("id, kind, from_value, to_value, note, staff_id, at")
      .eq("ticket_id", ticket.id)
      .order("at", { ascending: false })
      .then(({ data, error: err }) => (err ? setHistoryFailed(true) : setEvents((data ?? []) as Event[])));
  }, [ticket.id]);

  // Outra prioridade traz outro prazo: a data antiga sai do campo, a não ser que tenha sido trocada à mão.
  function changePriority(next: Priority) {
    setPriority(next);
    const original = new Date(ticket.deadline_at);
    if (next === ticket.priority) setDeadline((d) => d ?? original);
    else setDeadline((d) => (d?.getTime() === original.getTime() ? null : d));
  }

  async function save(nextStatus: TicketStatus | null, nextDeadline: Date | null) {
    const changes = { p_ticket: ticket.id, p_status: nextStatus, p_deadline: nextDeadline ? nextDeadline.toISOString() : null, p_note: note };
    const { error: err } = priority !== ticket.priority
      ? await supabase.rpc("maintenance_set_priority", { ...changes, p_priority: priority })
      : await supabase.rpc("maintenance_set_status", changes);
    if (err) return setError(t(errorKey(err)));
    onDone();
  }

  const nameOf = (id: string | null) => staffName(staffList.find((s) => s.id === id)) || "—";
  const describe = (e: Event) => {
    if (e.kind === "status" && e.to_value) return `${t("maintenance.ev_status")}: ${t(STATUS_LABEL[e.to_value as TicketStatus])}`;
    if (e.kind === "deadline" && e.to_value) return `${t("maintenance.ev_deadline")}: ${formatDateTime(e.to_value, locale)}`;
    if (e.kind === "priority" && e.to_value) return `${t("maintenance.ev_priority")}: ${t(PRIORITY_LABEL[e.to_value as Priority])}`;
    return t(`maintenance.ev_${e.kind}` as MessageKey);
  };

  const cancelled = closed ? events?.find((e) => e.kind === "cancelled") : undefined;
  const { steps, flag } = maintenanceSteps(ticket, events);
  const stepState = {
    done: t("maintenance.stepDone"), current: t("maintenance.stepCurrent"), upcoming: t("maintenance.stepUpcoming"),
    unknown: t(events ? "maintenance.notRecorded" : historyFailed ? "maintenance.notLoaded" : "app.loading"),
  };

  return (
    <Dialog
      wide
      title={ticket.location}
      onClose={onClose}
      footer={
        <>
          <DialogCancel>{t("app.close")}</DialogCancel>
          {isManagement && (
            <button
              className="primary"
              onClick={() => void save(status !== ticket.status ? status : null, deadline && deadline.toISOString() !== new Date(ticket.deadline_at).toISOString() ? deadline : null)}
            >
              {t("maintenance.save")}
            </button>
          )}
          {!isManagement && canResolve && ticket.status !== "resolved" && (
            <button className="primary" onClick={() => void save("resolved", null)}>{t("maintenance.resolve")}</button>
          )}
        </>
      }
    >
      {flag && <p className="step-flag"><span className="tag" role="status">{t(STATUS_LABEL[flag])}</span></p>}
      <StepRuler
        label={t("maintenance.steps")}
        steps={steps.map((s) => ({
          key: s.key, state: s.state, label: t(STATUS_LABEL[s.key as TicketStatus]), stateLabel: stepState[s.state as keyof typeof stepState],
          hint: s.at ? [formatDateTime(s.at, locale), s.by && nameOf(s.by)].filter(Boolean).join(" · ") : undefined,
        }))}
      />
      {cancelled?.note && <p>{t("maintenance.cancelReason", { reason: cancelled.note })}</p>}
      <p>{ticket.description}</p>
      <p className="muted small-text">
        {t(PRIORITY_LABEL[ticket.priority])} · {t("maintenance.deadline")}: {formatDateTime(ticket.deadline_at, locale)}
      </p>

      {isManagement && (
        <div className="status-box" role="group" aria-label={t("maintenance.statusBox")}>
          <p className="status-now"><strong>{t("maintenance.statusBox")}</strong> <span className={`tag${ticket.status === "resolved" ? " tag-ok" : ""}`}>{t(STATUS_LABEL[ticket.status])}</span></p>
          <label>
            {t("maintenance.setStatus")}
            <select value={status} onChange={(e) => setStatus(e.target.value as TicketStatus)}>
              {(Object.keys(STATUS_LABEL) as TicketStatus[]).filter((s) => s !== "cancelled").map((s) => <option key={s} value={s}>{t(STATUS_LABEL[s])}</option>)}
            </select>
          </label>
          {ticket.status !== "resolved" && <button type="button" className="primary" onClick={() => void save("resolved", null)}><Check size={16} aria-hidden="true" /> {t("maintenance.resolve")}</button>}
        </div>
      )}
      {isManagement && (
        <div className="form">
          <div className="form-grid">
            <label>
              {t("maintenance.priority")}
              <select value={priority} onChange={(e) => changePriority(e.target.value as Priority)}>
                {(Object.keys(PRIORITY_LABEL) as Priority[]).map((p) => <option key={p} value={p}>{t(PRIORITY_LABEL[p])}</option>)}
              </select>
            </label>
            <label style={{ gridColumn: "1 / -1" }}>
              {t("maintenance.newDeadline")}
              <DateTimeInput value={deadline} onChange={setDeadline} />
            </label>
          </div>
          {priority !== ticket.priority && !deadline && status !== "resolved" && (
            <p className="hint" role="status">{t("maintenance.priorityHint", { priority: t(PRIORITY_LABEL[priority]) })}</p>
          )}
        </div>
      )}
      {(isManagement || canResolve) && (
        <label className="form" style={{ marginTop: "1rem" }}>
          {t("maintenance.whatDone")} <small>({t("app.optional")})</small>
          <textarea rows={2} value={note} onChange={(e) => setNote(e.target.value)} />
        </label>
      )}
      <Notice kind="error">{error}</Notice>

      <h2 className="section-title">{t("maintenance.history")}</h2>
      {historyFailed && <p className="warn-text small-text" role="alert">{t("maintenance.historyFailed")}</p>}
      <ol className="timeline compact">
        {(events ?? []).map((e) => (
          <li key={e.id} className="timeline-item">
            <span className="timeline-time">{formatDateTime(e.at, locale)}</span>
            <div className="timeline-body">
              <strong>{nameOf(e.staff_id)}</strong> · {describe(e)}
              {e.note && <p className="timeline-text">{e.note}</p>}
            </div>
          </li>
        ))}
      </ol>
    </Dialog>
  );
}

/** Lembrete ao Manager (B34/B35): prazo vencido sem alteração; respostas rápidas; adiar não resolve. */
const DISMISS_KEY = "maint.reminder.until";
/** O X dispensa todos os avisos de prazo por 1 hora (neste navegador). */
function reminderDismissed(): boolean {
  try { return Number(window.sessionStorage.getItem(DISMISS_KEY) ?? 0) > Date.now(); } catch { return false; }
}
function dismissReminders(): void {
  try { window.sessionStorage.setItem(DISMISS_KEY, String(Date.now() + 3_600_000)); } catch { /* armazenamento indisponível */ }
}

export function MaintenanceReminder() {
  const { t, locale } = useI18n();
  const { isManagement } = useAuth();
  const toast = useToast();
  const [items, setItems] = useState<Ticket[]>([]);
  const [deadline, setDeadline] = useState<Date | null>(null);
  const [note, setNote] = useState("");
  const [mode, setMode] = useState<"in_progress" | "on_hold" | null>(null);

  const load = useCallback(async () => {
    if (!isManagement) return;
    if (reminderDismissed()) return setItems([]);
    const { data } = await supabase.rpc("maintenance_reminders");
    setItems((data ?? []) as Ticket[]);
  }, [isManagement]);

  useEffect(() => {
    void load();
    const id = window.setInterval(() => void load(), 5 * 60_000);
    return () => window.clearInterval(id);
  }, [load]);

  // Não interrompe quem está preenchendo outro formulário: espera todas as outras janelas fecharem.
  const [blocked, setBlocked] = useState(false);
  const shown = useRef(false);
  useEffect(() => {
    const check = () => setBlocked(document.querySelectorAll("dialog[open]").length > 0 && !shown.current);
    check();
    const mo = new MutationObserver(check);
    mo.observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ["open"] });
    return () => mo.disconnect();
  }, []);

  const current = items[0];
  if (!current) { shown.current = false; return null; }
  if (blocked && !shown.current) return null;
  shown.current = true;

  async function answer(status: TicketStatus | "later") {
    if (status === "later") {
      const { error } = await supabase.rpc("snooze_maintenance_reminder", { p_ticket: current.id });
      if (error) return toast.error(t(errorKey(error)));
    } else {
      const { error } = await supabase.rpc("maintenance_set_status", {
        p_ticket: current.id,
        p_status: status,
        p_deadline: status === "in_progress" && deadline ? deadline.toISOString() : null,
        p_note: note,
      });
      if (error) return toast.error(t(errorKey(error)));
      toast.success(t("maintenance.updated"));
    }
    setMode(null);
    setNote("");
    setDeadline(null);
    await load();
  }

  return (
    <Dialog title={t("maintenance.reminderTitle")} onClose={() => { dismissReminders(); setItems([]); }}>
      {items.length > 1 && <p className="small-text muted">{t("maintenance.reminderCount", { n: 1, total: items.length })}</p>}
      <p><strong>{current.location}</strong> — {current.description}</p>
      <p className="muted small-text">{t("maintenance.deadline")}: {formatDateTime(current.deadline_at, locale)}</p>
      {mode === "in_progress" && (
        <label className="form">
          {t("maintenance.newDeadline")}
          <DateTimeInput required value={deadline} onChange={setDeadline} />
        </label>
      )}
      {mode === "on_hold" && (
        <label className="form">
          {t("maintenance.whatDone")}
          <textarea rows={2} value={note} onChange={(e) => setNote(e.target.value)} autoFocus />
        </label>
      )}
      <div className="button-row">
        <button className="primary" onClick={() => void answer("resolved")}>{t("maintenance.reminderResolved")}</button>
        {mode === "in_progress" ? (
          <button disabled={!deadline} onClick={() => void answer("in_progress")}>{t("app.save")}</button>
        ) : (
          <button onClick={() => setMode("in_progress")}>{t("maintenance.reminderInProgress")}</button>
        )}
        {mode === "on_hold" ? (
          <button disabled={!note.trim()} onClick={() => void answer("on_hold")}>{t("app.save")}</button>
        ) : (
          <button onClick={() => setMode("on_hold")}>{t("maintenance.reminderOnHold")}</button>
        )}
        <button className="ghost" onClick={() => void answer("later")}>{t("maintenance.reminderLater")}</button>
      </div>
    </Dialog>
  );
}
