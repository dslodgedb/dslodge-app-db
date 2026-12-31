import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from "react";
import { Megaphone, Pencil, Plus, Trash2 } from "lucide-react";
import { useAuth } from "@/auth/AuthProvider";
import { useI18n } from "@/i18n";
import { errorKey } from "@/lib/errors";
import { supabase } from "@/lib/supabase";
import { formatDateTime, dublinWallTimeToDate } from "@/lib/time";
import { Dialog, DialogCancel } from "./Dialog";
import { Notice } from "./Notice";
import { RowMenu } from "./residents/RowMenu";
import { NoticeCarousel } from "./NoticeCarousel";
import { Skeleton } from "./Skeleton";
import { useRefresh } from "@/lib/useRefresh";
import { NoticeEditor, NoticeRuns, NoticeText } from "./NoticeEditor";
import { joinNotice, noticeClass, plainNotice, serializeNotice, splitNotice, TITLE_MAX } from "@/lib/noticeText";
import { useServerNow } from "@/lib/useRulerTicks";
import { DateInput } from "./DateInput";

const MAX = 1000; // limite do banco, contando a formatação

type Row = { id: string; body: string; lodge_id: string | null; created_at: string; expires_at: string | null };

const NONE: Row[] = [];

type CardData = Pick<Row, "body" | "lodge_id" | "expires_at"> & { created_at?: string };

/** Um aviso: selo New nas primeiras 24 horas, título, texto, quem assina, casa e datas. Com `onOpen`, o texto para em 2 linhas e oferece abrir inteiro. */
function NoticeCard({ row, onOpen, actions }: { row: CardData; onOpen?: () => void; actions?: ReactNode }) {
  const { t, locale } = useI18n();
  const { lodges } = useAuth();
  const now = useServerNow();
  const ref = useRef<HTMLParagraphElement>(null);
  const [long, setLong] = useState(false);
  const { title, text } = useMemo(() => splitNotice(row.body), [row.body]);
  const clamp = !!onOpen;
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || !clamp) return;
    const measure = () => setLong(el.scrollHeight > el.clientHeight + 1);
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [row.body, clamp]);
  const isNew = !row.created_at || now.getTime() - new Date(row.created_at).getTime() < 24 * 3_600_000;
  return (
    <article className="notice-card">
      <div className="notice-main">
        {(isNew || title.length > 0) && (
          <div className="notice-top">
            {title.length > 0 && <h3><NoticeRuns runs={title} /></h3>}
            {isNew && <span className="notice-new-tag">{t("notices.isNew")}</span>}
          </div>
        )}
        <div className="notice-meta">
          <span>{t("notices.author")}</span>
          <span>{row.lodge_id ? lodges.find((l) => l.id === row.lodge_id)?.short_name ?? "" : t("notices.bothHouses")}</span>
          {row.created_at && <span>{formatDateTime(row.created_at, locale)}</span>}
          {row.expires_at && <span>{t("notices.until", { date: formatDateTime(row.expires_at, locale).slice(0, 10) })}</span>}
        </div>
        <p ref={ref} className={`notice-body${clamp ? " is-clamped" : ""}`}><NoticeRuns runs={text} /></p>
        {long && <button type="button" className="notice-link" onClick={onOpen}>{t("notices.readFull")}</button>}
      </div>
      {actions && <div className="notice-actions">{actions}</div>}
    </article>
  );
}

/**
 * Notice Board da Home: um aviso por vez. Só o Admin publica; o autor aparece sempre como "Management" (quem fez fica no Audit).
 * `newSignal`: o botão New Notice fica no título da página; cada aumento abre o editor.
 * `lodgeId` + `readOnly` servem à prévia de uma casa: só os avisos que ela vê, sem edição.
 */
export function NoticeBoard({ lodgeId, readOnly = false, newSignal }: { lodgeId?: string; readOnly?: boolean; newSignal?: number }) {
  const { t } = useI18n();
  const { isManagement } = useAuth();
  const canEdit = isManagement && !readOnly;
  const [rows, setRows] = useState<Row[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [editing, setEditing] = useState<Row | "new" | null>(null);
  const [removing, setRemoving] = useState<Row | null>(null);
  const [reading, setReading] = useState<Row | null>(null);
  const [all, setAll] = useState(false);

  const seen = useRef(newSignal);
  useEffect(() => {
    if (newSignal !== undefined && newSignal !== seen.current) setEditing("new");
    seen.current = newSignal;
  }, [newSignal]);

  const load = useCallback(() => {
    void (async () => {
      const { data, error } = await supabase.from("notices").select("id, body, lodge_id, created_at, expires_at").order("created_at", { ascending: false });
      if (error) throw error;
      setRows((data ?? []) as Row[]);
      setFailed(false);
    })().catch(() => setFailed(true));
  }, []);
  useRefresh(load);

  const shown = useMemo(() => rows?.filter((n) => !lodgeId || n.lodge_id === null || n.lodge_id === lodgeId) ?? null, [rows, lodgeId]);
  const actions = (n: Row) => canEdit && (
    <>
      <button type="button" className="small" onClick={() => setEditing(n)}><Pencil size={15} aria-hidden="true" />{t("notices.edit")}</button>
      <button type="button" className="small" onClick={() => setRemoving(n)}><Trash2 size={15} aria-hidden="true" />{t("notices.remove")}</button>
    </>
  );

  const menu = (n: Row) => canEdit && (
    <RowMenu label={t("notices.actions")} items={[
      { key: "edit", label: t("notices.edit"), onSelect: () => setEditing(n) },
      { key: "remove", label: t("notices.remove"), danger: true, onSelect: () => setRemoving(n) },
    ]} />
  );
  const head = (nav: ReactNode) => (
    <>
    <header className="notice-head">
      <h2 className="notice-title"><Megaphone size={18} aria-hidden="true" />{t("notices.title")}</h2>
      {nav}
      <span className="notice-head-actions">
        {shown && shown.length > (canEdit ? 0 : 1) && <button type="button" className="notice-link" aria-label={canEdit ? `${t("notices.manage")} ${t("notices.manageWhat")}` : undefined} onClick={() => setAll(true)}>{canEdit ? <>{t("notices.manage")}<span className="is-wide"> {t("notices.manageWhat")}</span></> : t("notices.viewAll")}</button>}
        {canEdit && newSignal === undefined && <button type="button" className="notice-new primary" onClick={() => setEditing("new")}><Plus size={16} aria-hidden="true" />{t("notices.new")}</button>}
      </span>
    </header>
    {failed && <p className="notice-failed" role="status">{t(shown ? "notices.refreshFailed" : "notices.loadFailed")} <button type="button" className="notice-link" onClick={load}>{t("app.retry")}</button></p>}
    </>
  );

  return (
    <aside className="notice-board" aria-label={t("notices.title")}>
      <NoticeCarousel items={shown ?? NONE} label={t("notices.title")} header={head} render={(n) => <NoticeCard row={n} onOpen={() => setReading(n)} actions={menu(n)} />}
        empty={shown ? <p className="notice-empty">{t("notices.empty")}</p> : !failed && <Skeleton rows={2} label={t("app.loading")} />} />
      {all && shown && (
        <Dialog wide title={t("notices.title")} onClose={() => setAll(false)}>
          <ul className="notice-all">
            {shown.map((n) => <li key={n.id}><NoticeCard row={n} actions={actions(n)} /></li>)}
          </ul>
        </Dialog>
      )}
      {reading && <Dialog title={t("notices.text")} onClose={() => setReading(null)}><NoticeCard row={reading} /></Dialog>}
      {editing && <NoticeDialog row={editing === "new" ? null : editing} onClose={() => setEditing(null)} onDone={() => { setEditing(null); load(); }} />}
      {removing && <RemoveDialog row={removing} onClose={() => setRemoving(null)} onDone={() => { setRemoving(null); load(); }} />}
    </aside>
  );
}

function NoticeDialog({ row, onClose, onDone }: { row: Row | null; onClose: () => void; onDone: () => void }) {
  const { t } = useI18n();
  const { lodges } = useAuth();
  // Ao editar, o título volta ao seu campo; primeira linha com formatação fica no texto, para não perder o estilo.
  const [start] = useState(() => {
    const { title: line, text } = splitNotice(row?.body ?? "");
    return line.length && line.every((r) => !noticeClass(r.style)) ? { title: line.map((r) => r.text).join(""), text: serializeNotice(text) } : { title: "", text: row?.body ?? "" };
  });
  const [title, setTitle] = useState(start.title);
  const [text, setText] = useState(start.text);
  const body = joinNotice(title, text);
  const left = MAX - body.trim().length;
  const [lodge, setLodge] = useState(row?.lodge_id ?? "");
  const [until, setUntil] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const { error: err } = row
      ? await supabase.rpc("edit_notice", { p_id: row.id, p_body: body })
      : await supabase.rpc("post_notice", { p_body: body, p_lodge: lodge || null, p_expires_at: until ? dublinWallTimeToDate(until, "23:59").toISOString() : null });
    setBusy(false);
    if (err) return setError(t(errorKey(err)));
    onDone();
  }
  return (
    <Dialog
      wide
      title={row ? t("notices.editTitle") : t("notices.new")}
      onClose={onClose}
      footer={<><DialogCancel>{t("app.cancel")}</DialogCancel><button type="submit" form="notice-form" className="primary" disabled={busy || !plainNotice(text).trim() || left < 0}>{row ? t("app.save") : t("notices.post")}</button></>}
    >
      <div className="notice-compose">
        <form id="notice-form" className="form" onSubmit={submit}>
          <label>{t("notices.titleField")} <small>({t("app.optional")})</small>
            <input type="text" ref={(el) => { if (el && !row) el.setAttribute("autofocus", ""); }} value={title} maxLength={TITLE_MAX} onChange={(e) => setTitle(e.target.value)} />
          </label>
          <div className="notice-field">
            <span aria-hidden="true">{t("notices.text")}</span>
            <NoticeEditor value={text} onChange={setText} label={t("notices.text")} focus={!!row} />
            <small className="hint">{t("notices.formatHint")}</small>
            <small className={left < 0 ? "warn-text" : "hint"}>{t(left < 0 ? "notices.over" : "notices.left", { n: Math.abs(left), max: MAX })}</small>
          </div>
          {!row && (
            <div className="notice-pair">
              <label>{t("notices.for")}
                <select value={lodge} onChange={(e) => setLodge(e.target.value)}>
                  <option value="">{t("notices.bothHouses")}</option>
                  {lodges.map((l) => <option key={l.id} value={l.id}>{l.short_name}</option>)}
                </select>
              </label>
              <label>{t("notices.showUntil")} <small>({t("app.optional")})</small><DateInput value={until} onChange={setUntil} /></label>
            </div>
          )}
          <p className="hint">{t("notices.hint")}</p>
          <Notice kind="error">{error}</Notice>
        </form>
        <section className="notice-live" aria-label={t("notices.preview")}>
          <h3>{t("notices.preview")}</h3>
          {plainNotice(body).trim()
            ? <NoticeCard row={{ body, lodge_id: lodge || null, created_at: row?.created_at, expires_at: row ? row.expires_at : until ? dublinWallTimeToDate(until, "23:59").toISOString() : null }} />
            : <p className="hint">{t("notices.previewEmpty")}</p>}
        </section>
      </div>
    </Dialog>
  );
}

function RemoveDialog({ row, onClose, onDone }: { row: Row; onClose: () => void; onDone: () => void }) {
  const { t } = useI18n();
  const [error, setError] = useState<string | null>(null);
  async function go() {
    const { error: err } = await supabase.rpc("remove_notice", { p_id: row.id });
    if (err) return setError(t(errorKey(err)));
    onDone();
  }
  return (
    <Dialog title={t("notices.removeTitle")} onClose={onClose} footer={<><DialogCancel>{t("app.cancel")}</DialogCancel><button type="button" className="danger" onClick={() => void go()}>{t("notices.removeConfirm")}</button></>}>
      <p className="notice-body notice-preview"><NoticeText body={row.body} /></p>
      <Notice kind="error">{error}</Notice>
    </Dialog>
  );
}
