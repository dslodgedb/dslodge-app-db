import { useCallback, useEffect, useState, type FormEvent } from "react";
import { useAuth } from "@/auth/AuthProvider";
import { useI18n } from "@/i18n";
import { errorKey } from "@/lib/errors";
import { supabase } from "@/lib/supabase";
import { formatDateTime, dublinWallTimeToDate } from "@/lib/time";
import { Dialog, DialogCancel } from "./Dialog";
import { Notice } from "./Notice";

type Row = { id: string; body: string; lodge_id: string | null; created_at: string; expires_at: string | null };

/** Quadro de avisos no topo da Home. Só o Admin publica; todos veem e o autor aparece sempre como "Management" (quem fez fica no Audit). */
export function NoticeBoard() {
  const { t, locale } = useI18n();
  const { isManagement, lodges } = useAuth();
  const [rows, setRows] = useState<Row[] | null>(null);
  const [editing, setEditing] = useState<Row | "new" | null>(null);
  const [removing, setRemoving] = useState<Row | null>(null);

  const load = useCallback(async () => {
    try {
      const { data } = await supabase.from("notices").select("id, body, lodge_id, created_at, expires_at").order("created_at", { ascending: false });
      setRows((data ?? []) as Row[]);
    } catch {
      setRows([]);
    }
  }, []);
  useEffect(() => {
    void load();
    const id = window.setInterval(() => void load(), 120_000);
    const onFocus = () => void load();
    window.addEventListener("focus", onFocus);
    return () => { window.clearInterval(id); window.removeEventListener("focus", onFocus); };
  }, [load]);

  if (rows === null) return null;
  if (rows.length === 0 && !isManagement) return null;
  const house = (id: string | null) => (id ? lodges.find((l) => l.id === id)?.short_name ?? "" : t("notices.bothHouses"));

  return (
    <aside className="notice-board" aria-label={t("notices.title")}>
      <header className="notice-head">
        <span className="eyebrow">{t("notices.title")}</span>
        {isManagement && <button type="button" className="small primary" onClick={() => setEditing("new")}>{t("notices.new")}</button>}
      </header>
      {rows.length === 0 ? (
        <p className="muted">{t("notices.empty")}</p>
      ) : (
        <ul className="notice-list">
          {rows.map((n) => (
            <li key={n.id} className="notice-item">
              <p className="notice-body">{n.body}</p>
              <div className="notice-meta">
                <span>{t("notices.author")}</span>
                <span>· {formatDateTime(n.created_at, locale)}</span>
                {(n.lodge_id !== null || isManagement) && <span className="tag">{house(n.lodge_id)}</span>}
                {n.expires_at && <span className="muted">· {t("notices.until", { date: formatDateTime(n.expires_at, locale).slice(0, 10) })}</span>}
                {isManagement && (
                  <span className="notice-actions">
                    <button type="button" className="small ghost" onClick={() => setEditing(n)}>{t("notices.edit")}</button>
                    <button type="button" className="small ghost" onClick={() => setRemoving(n)}>{t("notices.remove")}</button>
                  </span>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
      {editing && <NoticeDialog row={editing === "new" ? null : editing} onClose={() => setEditing(null)} onDone={() => { setEditing(null); void load(); }} />}
      {removing && <RemoveDialog row={removing} onClose={() => setRemoving(null)} onDone={() => { setRemoving(null); void load(); }} />}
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
      footer={<><DialogCancel>{t("app.cancel")}</DialogCancel><button type="submit" form="notice-form" className="primary" disabled={busy || !body.trim()}>{row ? t("app.save") : t("notices.post")}</button></>}
    >
      <form id="notice-form" className="form" onSubmit={submit}>
        <label>{t("notices.text")}<textarea rows={4} maxLength={1000} value={body} onChange={(e) => setBody(e.target.value)} autoFocus /></label>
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
      <p>{row.body}</p>
      <Notice kind="error">{error}</Notice>
    </Dialog>
  );
}
