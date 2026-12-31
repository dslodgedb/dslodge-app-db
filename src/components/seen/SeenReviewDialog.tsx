import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { useAuth } from "@/auth/AuthProvider";
import { useI18n } from "@/i18n";
import { Dialog, DialogCancel } from "@/components/Dialog";
import { LoadFailed } from "@/components/LoadFailed";
import { Notice } from "@/components/Notice";
import { Skeleton } from "@/components/Skeleton";
import { useToast } from "@/components/Toast";
import { errorKey } from "@/lib/errors";
import { monthCountLabel, SEEN_SOURCE, type NoShowReview } from "@/lib/presence";
import { supabase } from "@/lib/supabase";
import { formatCivilDate, type Shift } from "@/lib/time";
import { residentName, staffName } from "@/lib/types";
import { useStaffList } from "@/lib/useStaffList";

type Row = {
  stay_id: string;
  first_name: string;
  last_name: string;
  bed_label: string;
  seen: boolean;
  sources: string[];
  seen_other_shift: boolean;
  absent: boolean;
};
type Loaded = { confirmed_at: string | null; confirmed_by: string | null; residents: Row[] };
const SIGNERS = ["porter", "manager", "owner", "developer"];

/**
 * Revisão do Seen de um turno. O dia termina dizendo quantos passaram à noite; a noite segue, na mesma
 * janela, para os No Shows: quem não foi visto em nenhum dos dois turnos. Nada é gravado sem confirmação.
 */
export function SeenReviewDialog({ lodgeId, day, shift, onClose, onDone, closeLabel }: { lodgeId: string; day: string; shift: Shift; onClose: () => void; onDone: () => void; closeLabel?: string }) {
  const { t, locale } = useI18n();
  const { isManagement } = useAuth();
  const toast = useToast();
  const people = useStaffList().filter((p) => SIGNERS.includes(p.role));
  const [rows, setRows] = useState<Row[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [marked, setMarked] = useState<Set<string>>(new Set());
  const [by, setBy] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [passed, setPassed] = useState<number | null>(null);
  const [step, setStep] = useState<"seen" | "passed" | "noShows">("seen");

  const load = useCallback(async () => {
    const { data, error: e } = await supabase.rpc("shift_seen_review", { p_lodge: lodgeId, p_day: day, p_shift: shift });
    setFailed(!!e);
    if (!e) setRows((data as Loaded).residents);
  }, [lodgeId, day, shift]);
  useEffect(() => { void load(); }, [load]);

  useEffect(() => {
    if (isManagement) return; // a gestão confirma no próprio nome
    void supabase.from("handover_shifts").select("staff_id").eq("lodge_id", lodgeId).is("closed_at", null).limit(1)
      .then(({ data }) => setBy((v) => v || (((data ?? []) as { staff_id: string }[])[0]?.staff_id ?? "")));
  }, [isManagement, lodgeId]);

  const here = (rows ?? []).filter((r) => !r.absent || r.seen);
  const absent = (rows ?? []).filter((r) => r.absent && !r.seen);
  const isSeen = (r: Row) => r.seen || marked.has(r.stay_id);
  const seen = here.filter(isSeen);

  async function confirm() {
    setBusy(true);
    setError(null);
    const { data, error: e } = await supabase.rpc("confirm_shift_seen", { p_lodge: lodgeId, p_day: day, p_shift: shift, p_seen: seen.map((r) => r.stay_id), p_by: by || null });
    if (e && /review_already_confirmed/.test(e.message)) {
      const { data: now } = await supabase.rpc("shift_seen_review", { p_lodge: lodgeId, p_day: day, p_shift: shift });
      toast.info(t("seenReview.already", { name: (now as Loaded | null)?.confirmed_by ?? "" }));
      return onDone();
    }
    setBusy(false);
    if (e) return setError(t(errorKey(e)));
    setPassed((data as { not_seen: number }).not_seen);
    setStep(shift === "day" ? "passed" : "noShows");
  }

  if (step === "noShows") return <NoShowStep lodgeId={lodgeId} day={day} houseSize={rows?.length ?? 0} onDone={onDone} />;
  if (step === "passed") {
    return (
      <Dialog title={t("seenReview.dayTitle")} onClose={onDone} footer={<button type="button" className="primary" onClick={onDone}>{t("seenReview.done")}</button>}>
        <p>{passed === 0 ? t("seenReview.passedNone") : passed === 1 ? t("seenReview.passedOne") : t("seenReview.passedMany", { n: passed ?? 0 })}</p>
      </Dialog>
    );
  }
  return (
    <Dialog
      wide
      title={t(shift === "day" ? "seenReview.dayTitle" : "seenReview.nightTitle")}
      onClose={onClose}
      footer={
        <>
          <DialogCancel>{closeLabel ?? t("app.cancel")}</DialogCancel>
          <button type="button" className="primary" disabled={busy || !rows || (!isManagement && !by)} onClick={() => void confirm()}>{t(error ? "seenReview.tryAgain" : "seenReview.confirm")}</button>
        </>
      }
    >
      <p className="seen-review-head">
        <span>{formatCivilDate(day, locale)}</span>
        {rows && <strong role="status">{t("seenReview.count", { seen: seen.length, missing: here.length - seen.length })}</strong>}
      </p>
      <p className="hint">{t("seenReview.hint")}</p>
      {failed ? <LoadFailed onRetry={load} /> : !rows ? <Skeleton rows={8} label={t("app.loading")} /> : (
        <ul className="seen-list seen-review-list">
          {here.map((r) => (
            <li key={r.stay_id} className={`seen-row${isSeen(r) ? " is-seen" : ""}`}>
              <label>
                <input type="checkbox" checked={isSeen(r)} disabled={r.seen || busy} onChange={() => setMarked((s) => flip(s, r.stay_id))} />
                <span className="seen-room mono">{r.bed_label}</span>
                <span className="seen-name">{residentName(r)}</span>
                {r.seen ? <small>{r.sources.map((s) => (SEEN_SOURCE[s] ? t(SEEN_SOURCE[s]) : s)).join(", ")}</small>
                  : shift === "night" && !r.seen_other_shift && !isSeen(r) && <small className="warn-text">{t("seenReview.notInDay")}</small>}
              </label>
            </li>
          ))}
        </ul>
      )}
      {absent.length > 0 && (
        <section className="seen-review-absent">
          <h3>{t("seenReview.absent")}</h3>
          <ul>{absent.map((r) => <li key={r.stay_id}><span className="mono">{r.bed_label}</span> <span>{residentName(r)}</span></li>)}</ul>
        </section>
      )}
      {!isManagement && rows && (
        <label className="form">
          {t("seenReview.by")}
          <select value={by} onChange={(e) => setBy(e.target.value)}>
            <option value="">{t("handover.filledByChoose")}</option>
            {people.map((p) => <option key={p.id} value={p.id}>{staffName(p)}</option>)}
          </select>
        </label>
      )}
      <Notice kind="error">{error}</Notice>
    </Dialog>
  );
}

const flip = (set: Set<string>, id: string) => {
  const next = new Set(set);
  if (!next.delete(id)) next.add(id);
  return next;
};

/** Passo 2 da noite: quem não foi visto em nenhum turno. Desmarcado fica de fora; sem candidatos, só conclui. */
function NoShowStep({ lodgeId, day, houseSize, onDone }: { lodgeId: string; day: string; houseSize: number; onDone: () => void }) {
  const { t } = useI18n();
  const toast = useToast();
  const [review, setReview] = useState<NoShowReview | null>(null);
  const [failed, setFailed] = useState(false);
  const [out, setOut] = useState<Set<string>>(new Set());
  const [limit, setLimit] = useState(3);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const { data, error: e } = await supabase.rpc("no_show_review", { p_lodge: lodgeId, p_day: day });
    setFailed(!!e);
    if (!e) setReview(data as NoShowReview);
  }, [lodgeId, day]);
  useEffect(() => {
    void load();
    void supabase.rpc("param_value", { p_key: "presence.no_show_monthly_alert" }).then(({ data }) => { if (typeof data === "number") setLimit(data); });
  }, [load]);

  const list = review?.candidates ?? [];
  const chosen = list.filter((c) => !out.has(c.stay_id));
  const none = !!review && list.length === 0;

  async function confirm() {
    setBusy(true);
    setError(null);
    const { data, error: e } = await supabase.rpc("confirm_no_shows", { p_lodge: lodgeId, p_day: day, p_stays: chosen.map((c) => c.stay_id) });
    setBusy(false);
    if (e) return setError(t(errorKey(e)));
    toast.success(t("noShows.confirmedOk"));
    for (const r of data as { stay_id: string; month_count: number }[]) {
      const c = list.find((x) => x.stay_id === r.stay_id);
      if (c && r.month_count >= limit) toast.info(t("noShows.limitReached", { name: residentName(c), count: r.month_count }));
    }
    onDone();
  }

  return (
    <Dialog
      wide={!none}
      title={t("noShows.title")}
      onClose={onDone}
      footer={none ? <button type="button" className="primary" onClick={onDone}>{t("seenReview.done")}</button> : (
        <>
          <DialogCancel>{t("seenReview.finishLater")}</DialogCancel>
          <button type="button" className="primary" disabled={busy || !review?.complete || chosen.length === 0} onClick={() => void confirm()}>
            {t(chosen.length === 1 ? "seenReview.confirmOne" : "seenReview.confirmMany", { n: chosen.length })}
          </button>
        </>
      )}
    >
      {failed ? <LoadFailed onRetry={load} /> : !review ? <Skeleton rows={5} label={t("app.loading")} /> : none ? <p>{t("seenReview.noNoShows")}</p> : (
        <>
          <p className="hint">{t("seenReview.noShowHint")}</p>
          {review.pending_slots.length > 0 && (
            <Notice kind="warning">
              {t("seenReview.listsFirst")}{" "}
              {review.pending_slots.map((s) => <Link key={s} className="tag" to={`/sheet?day=${day}&slot=${s}`} onClick={onDone}>{s}</Link>)}
            </Notice>
          )}
          {list.length > houseSize / 2 && <Notice kind="warning">{t("seenReview.tooMany")}</Notice>}
          <ul className="seen-list seen-review-list">
            {list.map((c) => (
              <li key={c.stay_id} className="seen-row">
                <label>
                  <input type="checkbox" checked={!out.has(c.stay_id)} disabled={busy} onChange={() => setOut((s) => flip(s, c.stay_id))} />
                  <span className="seen-room mono">{c.bed_label}</span>
                  <span className="seen-name">{residentName(c)}</span>
                  <small title={t("noShows.month")}>{monthCountLabel(c.month_count, limit)}</small>
                </label>
              </li>
            ))}
          </ul>
        </>
      )}
      <Notice kind="error">{error}</Notice>
    </Dialog>
  );
}
