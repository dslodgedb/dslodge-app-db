import { useEffect, useState } from "react";
import type { MessageKey } from "@/i18n";
import type { MentionRow } from "@/lib/mentions";
import { supabase } from "@/lib/supabase";

export type Entry = {
  id: string;
  lodge_id: string;
  kind: "note" | "round" | "maintenance" | "warning" | "laundry" | "shift" | "bed_cancel" | "bed_blacklist" | "bed_out" | "out_withdrawn" | "fw_deactivated" | "fridge_alert";
  report_code?: string | null;
  body: string;
  occurred_at: string;
  operational_day: string;
  round_slot: string | null;
  author_id: string;
  filled_by: string | null;
  late_reason: string | null;
  status: "active" | "voided";
  void_reason: string | null;
  version: number;
};
export type Mention = MentionRow & { entry_id: string; residents?: { first_name: string; last_name: string } | null };
export type Filter = "all" | "note" | "round" | "maintenance" | "warning" | "laundry";

/** Reports que podem ser editados ou anulados (os que têm código); Welfare Check, turno e lavanderia não. */
export const CORRECTABLE = new Set<Entry["kind"]>(["note", "maintenance", "warning", "bed_cancel", "bed_blacklist", "bed_out", "out_withdrawn", "fw_deactivated", "fridge_alert"]);
export const COLUMNS = "id, lodge_id, kind, body, occurred_at, operational_day, round_slot, author_id, filled_by, late_reason, status, void_reason, version";
export const KIND_LABEL: Record<Entry["kind"], MessageKey> = {
  note: "handover.filterNotes",
  round: "handover.filterRounds",
  maintenance: "handover.filterMaintenance",
  warning: "handover.filterWarnings",
  laundry: "handover.filterLaundry",
  shift: "handover.shiftTag",
  bed_cancel: "report.cancelled",
  bed_blacklist: "report.blacklisted",
  bed_out: "report.outDone",
  out_withdrawn: "report.outWithdrawn",
  fw_deactivated: "report.fwDeactivated",
  fridge_alert: "report.fridgeOut",
};

/** Entradas da Check-In List (12h, 18h, 22h) vs. Welfare Check (de 2 em 2 horas): o texto que o banco grava diferencia. */
export const isCheckIn = (e: Pick<Entry, "body">) => e.body.startsWith("Check-In");

/** Agrupa linhas de ronda seguidas numa só (s.6: o Handover não fica poluído). */
export function groupRounds(entries: Entry[]): Array<Entry | { kind: "round-group"; id: string; entries: Entry[] }> {
  const out: Array<Entry | { kind: "round-group"; id: string; entries: Entry[] }> = [];
  for (const e of entries) {
    const last = out[out.length - 1];
    if (e.kind === "round" && e.status === "active") {
      if (last && last.kind === "round-group" && isCheckIn(last.entries[0]) === isCheckIn(e)) last.entries.push(e);
      else out.push({ kind: "round-group", id: `g-${e.id}`, entries: [e] });
    } else out.push(e);
  }
  return out;
}

export const FILLER_ROLES = ["porter", "manager", "owner", "developer"];

export type TagColor = "red" | "amber" | "blue" | "green" | "violet" | "grey";
export const TAG_COLORS: TagColor[] = ["red", "amber", "blue", "green", "violet", "grey"];
export type HandoverTag = { id: string; code: string; label: string; color: TagColor; sort_order: number; visible: boolean; notify_default: boolean };

/** Tags do Handover (revisão 3). onlyVisible = as que o Admin deixou aparecer. */
export function useHandoverTags(onlyVisible: boolean): HandoverTag[] {
  const [tags, setTags] = useState<HandoverTag[]>([]);
  useEffect(() => {
    void supabase.from("handover_tags").select("id, code, label, color, sort_order, visible, notify_default").order("sort_order")
      .then(({ data }) => setTags(((data ?? []) as HandoverTag[]).filter((g) => !onlyVisible || g.visible)));
  }, [onlyVisible]);
  return tags;
}
