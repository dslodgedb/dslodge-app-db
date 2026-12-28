import { useCallback, useLayoutEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { useAuth } from "@/auth/AuthProvider";
import { useI18n } from "@/i18n";
import { errorKey } from "@/lib/errors";
import { supabase } from "@/lib/supabase";
import { formatDateTime, dublinWallTimeToDate } from "@/lib/time";
import { Dialog, DialogCancel } from "./Dialog";
import { Notice } from "./Notice";
import { NoticeCarousel } from "./NoticeCarousel";
import { Skeleton } from "./Skeleton";
import { useRefresh } from "@/lib/useRefresh";
import { NoticeEditor, NoticeText } from "./NoticeEditor";
import { plainNotice } from "@/lib/noticeText";

const MAX = 1000; // limite do banco, contando a formatação

type Row = { id: string; body: string; lodge_id: string | null; created_at: string; expires_at: string | null };

/** Texto do aviso no quadro: até 5 linhas; se passar, oferece abrir o texto inteiro. */
function ClampedNotice({ body, onOpen }: { body: string; onOpen: () => void }) {
  const { t } = useI18n();
  const ref = useRef<HTMLParagraphElement>(null);
  const [long, setLong] = useState(false);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => setLong(el.scrollHeight > el.clientHeight + 1);
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [body]);
  return (
    <>
      <p ref={ref} className="notice-body is-clamped"><NoticeText body={body} /></p>
      {long && <button type="button" className="notice-link" onClick={onOpen}>{t("notices.readFull")}</button>}
    </>
  );
}

/**
 * Notice Board da Home: um aviso por vez. Só o Admin publica; o autor aparece sempre como "Management" (quem fez fica no Audit).
 * `lodgeId` + `readOnly` servem à prévia de uma casa: só os avisos que ela vê, sem edição.
 */
export function NoticeBoard({ lodgeId, readOnly = false }: { lodgeId?: string; readOnly?: boolean }) {
  const { t, locale } = useI18n();
  const { isManagement, lodges } = useAuth();
  const canEdit = isManagement && !readOnly;
  const [rows, setRows] = useState<Row[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [editing, setEditing] = useState<Row | "new" | null>(null);
  const [removing, setRemoving] = useState<Row | null>(null);
  const [reading, setReading] = useState<Row | null>(null);
  const [all, setAll] = useState(false);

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
  const house = (id: string | null) => (id ? lodges.find((l) => l.id === id)?.short_name ?? "" : t("notices.bothHouses"));
  const meta = (n: Row) => (
    <div className="notice-meta">
      <span className="notice-by">{t("notices.author")}</span>
      <span>{formatDateTime(n.created_at, locale)}</span>
      {(n.lodge_id !== null || isManagement) && <span className="notice-house">{house(n.lodge_id)}</span>}
      {n.expires_at && <span>{t("notices.until", { date: formatDateTime(n.expires_at, locale).slice(0, 10) })}</span>}
      {canEdit && (
        <span className="notice-actions">
          <button type="button" onClick={() => setEditing(n)}>{t("notices.edit")}</button>
          <button type="button" onClick={() => setRemoving(n)}>{t("notices.remove")}</button>
        </span>
      )}
    </div>
  );

  return (
    <aside className="notice-board" aria-label={t("notices.title")}>
      <header className="notice-head">
        <h2 className="notice-title"><i aria-hidden="true" />{t("notices.title")}</h2>
        <span className="notice-head-actions">
          {shown && shown.length > 1 && <button type="button" className="notice-link" onClick={() => setAll(true)}>{t("notices.viewAll")}</button>}
          {canEdit && <button type="button" className="notice-new" onClick={() => setEditing("new")}>{t("notices.new")}</button>}
        </span>
      </header>
      {failed && (
        <p className="notice-failed" role="status">{t(shown ? "notices.refreshFailed" : "notices.loadFailed")} <button type="button" className="notice-link" onClick={load}>{t("app.retry")}</button></p>
      )}
      {shown === null ? !failed && <Skeleton rows={2} label={t("app.loading")} />
        : shown.length === 0 ? <p className="notice-empty">{t("notices.empty")}</p>
        : <NoticeCarousel items={shown} label={t("notices.title")} render={(n) => <><ClampedNotice body={n.body} onOpen={() => setReading(n)} />{meta(n)}</>} />}
      {all && shown && (
        <Dialog title={t("notices.title")} onClose={() => setAll(false)}>
          <ul className="notice-all">
            {shown.map((n) => <li key={n.id}><p className="notice-body notice-preview"><NoticeText body={n.body} /></p>{meta(n)}</li>)}
          </ul>
        </Dialog>
      )}
      {reading && <Dialog title={t("notices.text")} onClose={() => setReading(null)}><p className="notice-body notice-preview"><NoticeText body={reading.body} /></p></Dialog>}
      {editing && <NoticeDialog row={editing === "new" ? null : editing} onClose={() => setEditing(null)} onDone={() => { setEditing(null); load(); }} />}
      {removing && <RemoveDialog row={removing} onClose={() => setRemoving(null)} onDone={() => { setRemoving(null); load(); }} />}
    </aside>
  );
}

function NoticeDialog({ row, onClose, onDone }: { row: Row | null; onClose: () => void; onDone: () => void }) {
  const { t } = useI18n();
  const { lodges } = useAuth();
  const [body, setBody] = useState(row?.body ?? "");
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
      title={row ? t("notices.editTitle") : t("notices.new")}
      onClose={onClose}
      footer={<><DialogCancel>{t("app.cancel")}</DialogCancel><button type="submit" form="notice-form" className="primary" disabled={busy || !plainNotice(body).trim() || body.trim().length > MAX}>{row ? t("app.save") : t("notices.post")}</button></>}
    >
      <form id="notice-form" className="form" onSubmit={submit}>
        <div className="notice-field">
          <span aria-hidden="true">{t("notices.text")}</span>
          <NoticeEditor value={body} onChange={setBody} label={t("notices.text")} />
          <small className="hint">{t("notices.formatHint")}{body.length > MAX * 0.8 && ` ${t("notices.count", { n: body.length, max: MAX })}`}</small>
        </div>
        {!row && (
          <>
            <label>{t("notices.for")}
              <select value={lodge} onChange={(e) => setLodge(e.target.value)}>
                <option value="">{t("notices.bothHouses")}</option>
                {lodges.map((l) => <option key={l.id} value={l.id}>{l.short_name}</option>)}
              </select>
            </label>
            <label>{t("notices.showUntil")} <small>({t("app.optional")})</small><input type="date" value={until} onChange={(e) => setUntil(e.target.value)} /></label>
          </>
        )}
        <p className="hint">{t("notices.hint")}</p>
        <Notice kind="error">{error}</Notice>
      </form>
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
