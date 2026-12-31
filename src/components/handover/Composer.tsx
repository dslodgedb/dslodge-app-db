import { useEffect, useState, type FormEvent } from "react";
import { Check } from "lucide-react";
import { useAuth } from "@/auth/AuthProvider";
import { useI18n, type MessageKey } from "@/i18n";
import { errorKey } from "@/lib/errors";
import { keptTargets, type PickedMention } from "@/lib/mentions";
import { isLateFact } from "@/lib/occurrences";
import { supabase } from "@/lib/supabase";
import { staffName } from "@/lib/types";
import { useHandoverDraft, type DraftContent } from "@/lib/useHandoverDraft";
import type { useOccupancy } from "@/lib/useOccupancy";
import { onDutyFor, useOnDuty } from "@/lib/useOnDuty";
import { useOnline } from "@/lib/useOnline";
import { useStaffList } from "@/lib/useStaffList";
import { DateTimeField } from "../DateTimeField";
import { Dialog, DialogCancel } from "../Dialog";
import { MentionTextarea } from "../MentionTextarea";
import { Notice } from "../Notice";
import { StaffPicker } from "../StaffPicker";
import { FILLER_ROLES, useHandoverTags } from "./entries";

const FIRST_TAGS = 3;

export function Composer({
  lodgeId,
  shiftStaff,
  residents,
  onUnsaved,
  onPosted,
  onMaintenance,
  onWarning,
}: {
  lodgeId: string;
  shiftStaff?: string | null;
  residents: ReturnType<typeof useOccupancy>["beds"];
  /** Há texto por gravar, ou rascunho de outro turno à espera. */
  onUnsaved?: (unsaved: boolean) => void;
  onPosted: (code: string | null) => void;
  onMaintenance: () => void;
  onWarning: () => void;
}) {
  const { t } = useI18n();
  const { staff: me, isManagement, isStation, serverOffsetMs } = useAuth();
  const staffList = useStaffList();
  const { posts } = useOnDuty();
  const online = useOnline();
  // Beta: quem está preenchendo — começa com a pessoa escalada no Roster; dá para trocar.
  // Quem está no turno aberto vem primeiro; sem turno aberto, a pessoa escalada no Roster.
  const rostered = shiftStaff ?? onDutyFor(posts, lodgeId)?.staff_id ?? "";
  const [filledBy, setFilledBy] = useState<string | null>(null);
  const fillers = staffList.filter((s) => FILLER_ROLES.includes(s.role));
  const chosenFiller = filledBy ?? rostered;
  const [coAuthorIds, setCoAuthorIds] = useState<string[]>([]);
  const [body, setBody] = useState("");
  const [occurredAt, setOccurredAt] = useState<Date | null>(() => new Date());
  const [timeChosen, setTimeChosen] = useState(false); // hora escolhida pela pessoa; senão, é a de agora
  const [reason, setReason] = useState("");
  const [reasons, setReasons] = useState<string[]>([]);
  const tags = useHandoverTags(true);
  const [allTags, setAllTags] = useState(false);
  const [chosenTags, setChosenTags] = useState<string[]>([]);
  const [picked, setPicked] = useState<PickedMention[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [discarding, setDiscarding] = useState<"draft" | "offered" | null>(null);

  // Uma linha de tags; as escolhidas ficam sempre à vista.
  const shownTags = allTags ? tags : tags.filter((g, i) => i < FIRST_TAGS || chosenTags.includes(g.id));

  const fill = (d: DraftContent | null) => {
    setBody(d?.body ?? "");
    setPicked(d?.picked ?? []);
    setChosenTags(d?.tags ?? []);
    setCoAuthorIds(d?.coAuthors ?? []);
    setFilledBy(d?.filledBy ?? null);
    setOccurredAt(d?.occurredAt ? new Date(d.occurredAt) : new Date());
    setTimeChosen(!!d?.occurredAt);
    setReason(d?.reason ?? "");
  };
  const draft = useHandoverDraft({
    account: me?.id ?? "", lodgeId, shift: shiftStaff, fill, keepAuthor: setFilledBy,
    content: {
      body, picked, tags: chosenTags, coAuthors: coAuthorIds, reason,
      // Sem turno aberto, guarda a pessoa que a tela mostrava como autora.
      filledBy: filledBy ?? (shiftStaff ? null : body.trim() ? rostered || null : null),
      occurredAt: timeChosen && occurredAt ? occurredAt.toISOString() : null,
    },
  });

  useEffect(() => {
    void supabase.rpc("param_value", { p_key: "handover.late_reasons" }).then(({ data }) => setReasons((data ?? []) as string[]));
  }, []);

  const unsaved = !!body.trim() || draft.offered.length > 0;
  useEffect(() => onUnsaved?.(unsaved), [unsaved, onUnsaved]);

  const now = new Date(Date.now() + serverOffsetMs);
  const late = !!occurredAt && isLateFact(occurredAt, now) && !isManagement;

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!body.trim()) return;
    setBusy(true);
    setError(null);
    const sent = draft.send(filledBy);
    const { data: noteId, error: err } = await supabase.rpc("add_handover_note", {
      p_lodge: lodgeId,
      p_body: body,
      p_occurred_at: occurredAt ? occurredAt.toISOString() : null,
      p_mentions: keptTargets(picked, body), // só as que continuam no texto
      p_late_reason: late ? reason || null : null,
      p_filled_by: chosenFiller || null,
      p_tags: chosenTags,
      // Só envia colegas quando há (compatível com a assinatura anterior durante a atualização).
      ...(chosenFiller && coAuthorIds.length ? { p_co_authors: coAuthorIds } : {}),
    });
    setBusy(false);
    sent(!err);
    if (err) return setError(t(errorKey(err)));
    let code: string | null = null;
    if (typeof noteId === "string") {
      const { data: row } = await supabase.from("handover_entries").select("report_code").eq("id", noteId).maybeSingle();
      code = (row as { report_code?: string | null } | null)?.report_code ?? null;
    }
    onPosted(code);
  }

  return (
    <form className="card composer" onSubmit={submit}>
      <div className="composer-head">
        <h2>{t("handover.newEntry")}</h2>
        {draft.status === "saved" && <span className="hint draft-saved" role="status"><Check size={14} aria-hidden="true" />{t("handover.draftSaved")}</span>}
      </div>
      {!online && <Notice kind="info">{t(draft.status === "blocked" ? "handover.offlineNoDraft" : "handover.offlineDraft")}</Notice>}
      {draft.offered.length > 0 && (
        <Notice kind="info">{t("handover.otherDraft")}{" "}
          <button type="button" className="small" onClick={draft.restore}>{t("handover.restore")}</button>{" "}
          <button type="button" className="ghost small" onClick={() => setDiscarding("offered")}>{t("handover.discard")}</button>
        </Notice>
      )}
      <span className="composer-label" aria-hidden="true">{t("handover.narrative")}</span>
      <MentionTextarea value={body} onChange={setBody} picked={picked} onPicked={setPicked} lodgeId={lodgeId} beds={residents} staff={staffList}
        label={t("handover.narrative")} placeholder={t("handover.compose")} describedBy="compose-hint" />
      <p id="compose-hint" className="hint">{t("legal.freeTextHint")}</p>
      {tags.length > 0 && (
        <div className="phrase-chips tag-chips" role="group" aria-label={t("handover.tags")}>
          {shownTags.map((g) => {
            const on = chosenTags.includes(g.id);
            return (
              <button key={g.id} type="button" className={`chip tag-c-${g.color}${on ? " is-on" : ""}`} aria-pressed={on}
                onClick={() => setChosenTags((x) => (on ? x.filter((y) => y !== g.id) : [...x, g.id]))}>
                {g.label}
              </button>
            );
          })}
          {tags.length > FIRST_TAGS && (
            <button type="button" className="notice-link" aria-expanded={allTags} onClick={() => setAllTags(!allTags)}>
              {allTags ? t("handover.fewerTags") : t("handover.moreTags", { n: tags.length - shownTags.length })}
            </button>
          )}
        </div>
      )}
      <div className="composer-bar">
        <StaffPicker
          people={fillers.map((p) => ({ id: p.id, name: staffName(p) }))}
          author={filledBy}
          defaultId={rostered}
          hintKey={shiftStaff ? "handover.onShift" : "handover.notStartedHint"}
          coAuthors={chosenFiller ? coAuthorIds : []}
          onAuthor={setFilledBy}
          onCoAuthors={setCoAuthorIds}
          required={isStation}
        />
        <DateTimeField label="handover.occurredAt" value={occurredAt} onChange={(d) => { setOccurredAt(d); setTimeChosen(d !== null); }} />
        {late && (
          <label className="field">
            <span>{t("handover.lateReason")}</span>
            <select required value={reason} onChange={(e) => setReason(e.target.value)}>
              <option value="" />
              {reasons.map((r) => (
                <option key={r} value={r}>{t(`handover.reasons.${r}` as MessageKey)}</option>
              ))}
            </select>
          </label>
        )}
      </div>
      {late && <p className="hint warn-text">{t("handover.lateHint")}</p>}
      <Notice kind="error">{error}</Notice>
      <button type="submit" className="primary composer-save" disabled={busy || !body.trim() || (late && !reason) || (isStation && !chosenFiller)}>{t("handover.post")}</button>
      <div className="composer-actions">
        <button type="button" className="ghost small" onClick={onMaintenance}>{t("handover.createMaintenance")}</button>
        <button type="button" className="ghost small" onClick={onWarning}>{t("handover.recordWarning")}</button>
        {body.trim() && <button type="button" className="ghost small" disabled={busy} onClick={() => setDiscarding("draft")}>{t("handover.discardDraft")}</button>}
      </div>
      {discarding && (
        <Dialog title={t("handover.discardDraft")} onClose={() => setDiscarding(null)}
          footer={<><DialogCancel>{t("app.cancel")}</DialogCancel><button type="button" className="danger" onClick={() => { if (discarding === "draft") draft.discard(); else draft.drop(); setDiscarding(null); }}>{t("handover.discard")}</button></>}>
          <p>{t("handover.discardDraftBody")}</p>
        </Dialog>
      )}
    </form>
  );
}
