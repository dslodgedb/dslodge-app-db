import { LoadFailed } from "@/components/LoadFailed";
import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { useAuth } from "@/auth/AuthProvider";
import { useI18n } from "@/i18n";
import { supabase } from "@/lib/supabase";
import { useLatestRequest } from "@/lib/useLatestRequest";
import { errorKey } from "@/lib/errors";
import { monthCountLabel, noShowReviewDay, slotInstant, type NoShowConfirmed, type NoShowReview } from "@/lib/presence";
import { roomLabel } from "@/lib/rooms";
import { formatCivilDate, formatTime, type Shift } from "@/lib/time";
import { residentName } from "@/lib/types";
import { Dialog, DialogCancel } from "@/components/Dialog";
import { SeenReviewDialog } from "@/components/seen/SeenReviewDialog";
import { LodgeTabs } from "@/components/LodgeTabs";
import { useLodgeState } from "@/lib/activeLodge";
import { Notice } from "@/components/Notice";
import { Skeleton } from "@/components/Skeleton";
import { useToast } from "@/components/Toast";
import { DateInput } from "@/components/DateInput";

/** Lista final das 06h30 (s.5): o Office revisa, edita e confirma; contador por mês do calendário. */
export function NoShows() {
  const { t, locale } = useI18n();
  const { canWriteLodge, isManagement, serverOffsetMs } = useAuth();
  const [lodgeId, setLodgeId] = useLodgeState();
  const [day, setDay] = useState(() => noShowReviewDay(new Date(Date.now() + serverOffsetMs)));
  const [review, setReview] = useState<NoShowReview | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const [messages, setMessages] = useState<string[]>([]);
  const [undoing, setUndoing] = useState<NoShowConfirmed | null>(null);
  const [reason, setReason] = useState("");
  const [limit, setLimit] = useState(3);
  const [reviewing, setReviewing] = useState<Shift | null>(null);
  const toast = useToast();

  const begin = useLatestRequest();
  const load = useCallback(async () => {
    const isLatest = begin();
    const { data, error: e } = await supabase.rpc("no_show_review", { p_lodge: lodgeId, p_day: day });
    if (!isLatest()) return;
    setFailed(!!e);
    if (e) return setReview(null); // a lista de outro dia ou casa não pode ficar com o botão de confirmar
    const r = data as NoShowReview;
    setReview(r);
    setSelected(new Set(r.candidates.map((c) => c.stay_id)));
  }, [lodgeId, day, begin]);

  useEffect(() => {
    setMessages([]);
    setError(null);
    void load();
    void supabase.rpc("param_value", { p_key: "presence.no_show_monthly_alert" }).then(({ data }) => {
      if (typeof data === "number") setLimit(data);
    });
  }, [load]);

  const canConfirm = !!review && review.complete && review.day_finished && canWriteLodge(lodgeId) && selected.size > 0;

  async function confirm() {
    if (!review) return;
    setBusy(true);
    setError(null);
    const { data, error: e } = await supabase.rpc("confirm_no_shows", { p_lodge: lodgeId, p_day: day, p_stays: [...selected] });
    setBusy(false);
    if (e) return setError(t(errorKey(e)));
    const results = data as { stay_id: string; month_count: number }[];
    toast.success(t("noShows.confirmedOk"));
    const notes: string[] = [];
    for (const r of results) {
      if (r.month_count >= limit) {
        const c = review.candidates.find((x) => x.stay_id === r.stay_id);
        if (c) notes.push(t("noShows.limitReached", { name: residentName(c), count: r.month_count }));
      }
    }
    setMessages(notes);
    await load();
  }

  async function undo() {
    if (!undoing) return;
    const { error: e } = await supabase.rpc("undo_no_show", { p_id: undoing.id, p_reason: reason });
    if (e) return setError(t(errorKey(e)));
    setUndoing(null);
    setReason("");
    await load();
  }

  function toggle(stayId: string) {
    setSelected((s) => {
      const next = new Set(s);
      if (next.has(stayId)) next.delete(stayId);
      else next.add(stayId);
      return next;
    });
  }

  return (
    <section className="page">
      <header className="page-header">
        <h1>{t("noShows.title")}</h1>
        <LodgeTabs value={lodgeId} onChange={setLodgeId} />
      </header>

      <div className="toolbar">
        <label className="inline">
          {t("sheet.day")}
          <DateInput value={day} onChange={(v) => v && setDay(v)} />
        </label>
        <strong>{t("noShows.reviewOf", { date: formatCivilDate(day, locale) })}</strong>
      </div>

      {messages.map((m) => (
        <Notice key={m} kind="warning">{m}</Notice>
      ))}
      {failed && <LoadFailed onRetry={() => load()} />}
      {!review && !failed && <div className="card"><Skeleton rows={5} label={t("app.loading")} /></div>}
      <Notice kind="error">{error}</Notice>

      {review && (
        <>
          <div className="status-strip" role="status">
            <strong>{t(!review.day_finished ? "noShows.opensAt" : review.complete ? "noShows.ready" : "noShows.blockedTitle")}</strong>
            {review.day_finished && !review.reviews.night && <span className="muted">{t("noShows.nightFirst")}</span>}
            {review.pending_slots.length > 0 && (
              <>
                <span>{t("noShows.pendingSheets")}:</span>
                {review.pending_slots.map((s) => <Link key={s} className="tag" to={`/sheet?day=${review.operational_day}&slot=${s}`}>{s}</Link>)}
              </>
            )}
          </div>

          {/* O No Show parte do Seen: primeiro o do dia, depois o da noite. */}
          <ol className="steps">
            {(["day", "night"] as const).map((shift, i) => {
              const done = review.reviews[shift];
              const opens = shift === "day" ? "18:30" : "06:30";
              const isOpen = Date.now() + serverOffsetMs >= slotInstant(review.operational_day, opens).getTime();
              return (
                <li className="step-card" key={shift}>
                  <span className="step-n mono">{i + 1}</span>
                  <div>
                    <strong>{t(shift === "day" ? "seen.seenDay" : "seen.seenNight")}</strong>
                    <p className="muted small-text">
                      {done ? t("noShows.seenBy", { name: done.confirmed_by, time: formatTime(done.confirmed_at, locale) }) : isOpen ? t("noShows.seenPending") : t("noShows.seenOpens", { time: opens })}
                    </p>
                  </div>
                  {!done && isOpen && canWriteLodge(lodgeId) && (
                    <button onClick={() => setReviewing(shift)}>{t(shift === "day" ? "noShows.reviewDay" : "noShows.reviewNight")}</button>
                  )}
                </li>
              );
            })}
          </ol>

          <h2>{t("noShows.candidates")}</h2>
          {review.candidates.length === 0 ? (
            <p className="muted">{t("noShows.noCandidates")}</p>
          ) : (
            <table className="table check-table">
              <thead>
                <tr>
                  <th className="check-cell"><span className="sr-only">{t("noShows.select")}</span></th>
                  <th>{t("sheet.room")}</th>
                  <th>{t("sheet.bed")}</th>
                  <th>{t("sheet.resident")}</th>
                  <th>{t("noShows.month")}</th>
                </tr>
              </thead>
              <tbody>
                {review.candidates.map((c) => (
                  <tr key={c.stay_id}>
                    <td className="check-cell">
                      <input type="checkbox" aria-label={residentName(c)} checked={selected.has(c.stay_id)} onChange={() => toggle(c.stay_id)} />
                    </td>
                    <td className="room-cell">{roomLabel(t, c.room_kind, c.room_code)}</td>
                    <td>{c.bed_label}</td>
                    <td>
                      <Link to={`/residents/${c.resident_id}`}>{residentName(c)}</Link>
                    </td>
                    <td>{monthCountLabel(c.month_count, limit)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          {review.candidates.length > 0 && canWriteLodge(lodgeId) && (
            <div className="button-row">
              <button className="primary" disabled={busy || !canConfirm} onClick={() => void confirm()}>
                {t("noShows.confirm")}
              </button>
            </div>
          )}

          {review.confirmed.length > 0 && (
            <>
              <h2>{t("noShows.confirmed")}</h2>
              <table className="table">
                <tbody>
                  {review.confirmed.map((c) => (
                    <tr key={c.id} className={c.status === "undone" ? "row-inactive" : ""}>
                      <td>
                        <Link to={`/residents/${c.resident_id}`}>{residentName(c)}</Link>
                      </td>
                      <td>{c.status === "confirmed" ? monthCountLabel(c.month_count, limit) : `${t("noShows.undone")} — ${c.undo_reason ?? ""}`}</td>
                      <td>
                        {isManagement && c.status === "confirmed" && (
                          <button className="small" onClick={() => setUndoing(c)}>{t("noShows.undo")}</button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </>
          )}
        </>
      )}

      {reviewing && review && (
        <SeenReviewDialog key={`${lodgeId}:${review.operational_day}:${reviewing}`} lodgeId={lodgeId} day={review.operational_day} shift={reviewing}
          onClose={() => { setReviewing(null); void load(); }} onDone={() => { setReviewing(null); void load(); }} />
      )}
      {undoing && (
        <Dialog
          title={t("noShows.undoTitle")}
          onClose={() => setUndoing(null)}
          footer={
            <>
              <DialogCancel>{t("app.cancel")}</DialogCancel>
              <button className="primary" disabled={!reason.trim()} onClick={() => void undo()}>{t("noShows.undo")}</button>
            </>
          }
        >
          <p>{residentName(undoing)}</p>
          <label className="form">
            {t("noShows.undoReason")}
            <textarea rows={3} value={reason} onChange={(e) => setReason(e.target.value)} autoFocus />
          </label>
        </Dialog>
      )}
    </section>
  );
}
