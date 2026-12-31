import { useState } from "react";
import { useI18n } from "@/i18n";
import { errorKey } from "@/lib/errors";
import { hasMention, keptTargets, type MentionKind, type MentionTarget, type PickedMention } from "@/lib/mentions";
import { supabase } from "@/lib/supabase";
import type { useOccupancy } from "@/lib/useOccupancy";
import { useStaffList } from "@/lib/useStaffList";
import { Dialog, DialogCancel } from "../Dialog";
import { MentionTextarea } from "../MentionTextarea";
import { Notice } from "../Notice";
import type { Entry, Mention } from "./entries";

/**
 * Menções já gravadas, como o editor precisa. Rótulo null = o texto nunca teve "@nome" (Warning, manutenção, pessoa que
 * mudou de nome ou saiu da lista): não dá para saber se foi tirada, então o vínculo fica.
 */
export function storedMentions(body: string, rows: Mention[], nameOf: (id: string) => string): Stored[] {
  return rows.map((m) => {
    const kind: MentionKind = m.resident_id || m.staff_id ? "@" : m.ref_entry_id ? "!" : "#";
    const label = m.label ?? nameOf((m.resident_id ?? m.staff_id)!);
    const target = (m.resident_id ? { resident_id: m.resident_id } : m.staff_id ? { staff_id: m.staff_id } : m.room_id ? { room_id: m.room_id }
      : m.bed_id ? { bed_id: m.bed_id } : { ref_entry_id: m.ref_entry_id }) as MentionTarget;
    return { kind, label: hasMention(body, kind, label) ? label : null, target };
  });
}
type Stored = Omit<PickedMention, "label"> & { label: string | null };

export function EditEntry({ entry, mode, mentions, mentionsError, beds, onClose, onDone }: { entry: Entry; mode: "edit" | "void"; mentions: Stored[]; mentionsError: string | null; beds: ReturnType<typeof useOccupancy>["beds"]; onClose: () => void; onDone: () => void }) {
  const { t } = useI18n();
  const staffList = useStaffList();
  const [text, setText] = useState(mode === "edit" ? entry.body : "");
  // Lidas uma vez: uma releitura da tela não muda o que está sendo editado.
  const [stored] = useState(mentions);
  const [unread] = useState(mentionsError); // os vínculos gravados não carregaram
  const [picked, setPicked] = useState<PickedMention[]>([]);
  const [error, setError] = useState<string | null>(null);

  async function save() {
    const kept = keptTargets([...stored, ...picked], text);
    // Sem saber os gravados, null deixa todos como estão; juntar um novo apagaria os antigos.
    if (unread && kept.length) return setError(t(unread as Parameters<typeof t>[0]));
    const { error: err } =
      mode === "edit"
        ? await supabase.rpc("correct_handover_note", { p_id: entry.id, p_body: text, p_mentions: unread ? null : kept })
        : await supabase.rpc("void_handover_note", { p_id: entry.id, p_reason: text });
    if (err) return setError(t(errorKey(err)));
    onDone();
  }

  return (
    <Dialog
      title={mode === "edit" ? t("handover.edit") : t("handover.void")}
      onClose={onClose}
      footer={
        <>
          <DialogCancel>{t("app.cancel")}</DialogCancel>
          <button className={mode === "void" ? "danger" : "primary"} disabled={!text.trim()} onClick={() => void save()}>
            {mode === "edit" ? t("app.save") : t("handover.void")}
          </button>
        </>
      }
    >
      {mode === "edit" ? (
        <div className="form mention-edit">
          <span aria-hidden="true">{t("handover.title")}</span>
          <MentionTextarea value={text} onChange={setText} picked={picked} onPicked={setPicked} lodgeId={entry.lodge_id} beds={beds} staff={staffList}
            label={t("handover.title")} rows={4} linked={stored} autoFocus excludeEntry={entry.id} />
        </div>
      ) : (
        <label className="form">
          {t("handover.voidReason")}
          <textarea rows={4} value={text} onChange={(e) => setText(e.target.value)} autoFocus />
        </label>
      )}
      <Notice kind="error">{error}</Notice>
    </Dialog>
  );
}
