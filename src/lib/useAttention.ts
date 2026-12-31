import { useCallback, useState } from "react";
import { useI18n, type MessageKey } from "@/i18n";
import type { PendingCounts } from "./pending";
import { supabase } from "./supabase";
import { useLatestRequest } from "./useLatestRequest";
import { useRefresh } from "./useRefresh";

export type AttentionItem = { key: string; lodgeId: string; text: string; to: string; code: string | null; urgent: boolean; due: "overdue" | "now" | null };
type Items = {
  unconfirmed_warnings?: { resident_name: string; report_code: string }[];
  fridge_alerts?: { fridge_name: string; temperature: number; report_code: string }[];
};
type Loaded = { counts: PendingCounts; items: Items };

/** Tarefas: só na visão do Admin; na casa elas têm cartão próprio. */
const TASKS = { key: "tasks", label: "pending.tasks", to: "/tasks", urgent: false } as const;
const COUNTS: { key: keyof PendingCounts; label: MessageKey; to: string; urgent: boolean }[] = [
  { key: "checks", label: "pending.checks", to: "/sheet", urgent: true },
  { key: "rounds", label: "pending.rounds", to: "/handover", urgent: true },
  { key: "no_shows", label: "pending.noShows", to: "/no-shows", urgent: false },
  { key: "absences", label: "pending.absences", to: "/absences", urgent: false },
  { key: "maintenance", label: "pending.maintenance", to: "/maintenance", urgent: false },
];
const ORDER: string[] = ["warning", "fridge", ...COUNTS.map((c) => c.key), TASKS.key];

async function loadHouse(id: string): Promise<Loaded> {
  const [counts, items] = await Promise.all([supabase.rpc("pending_counts", { p_lodge: id }), supabase.rpc("attention_items", { p_lodge: id })]);
  if (counts.error || items.error || !counts.data) throw counts.error ?? items.error ?? new Error("no_data");
  return { counts: counts.data as PendingCounts, items: (items.data ?? {}) as Items };
}

/** O que precisa de atenção, uma linha por tipo e casa. Uma casa que falhou aparece em `failed` e mantém o que já se sabia dela. */
export function useAttention(lodgeIds: string[], withTasks = false): { items: AttentionItem[]; failed: string[]; loading: boolean } {
  const { t } = useI18n();
  const key = lodgeIds.join(",");
  const latest = useLatestRequest();
  const [state, setState] = useState<{ key: string; byHouse: Record<string, Loaded>; failed: string[] } | null>(null);

  const load = useCallback(() => {
    if (!key) return;
    const isLatest = latest();
    const ids = key.split(",");
    void Promise.allSettled(ids.map(loadHouse)).then((results) => {
      if (!isLatest()) return;
      setState((before) => {
        const byHouse = before?.key === key ? { ...before.byHouse } : {};
        results.forEach((r, i) => { if (r.status === "fulfilled") byHouse[ids[i]] = r.value; });
        return { key, byHouse, failed: ids.filter((_, i) => results[i].status === "rejected") };
      });
    });
  }, [key, latest]);
  useRefresh(load);

  if (state?.key !== key) return { items: [], failed: [], loading: true };
  const found: { kind: string; item: AttentionItem }[] = [];
  for (const id of lodgeIds) {
    const h = state.byHouse[id];
    if (!h) continue;
    const add = (kind: string, text: string, to: string, urgent: boolean, code: string | null = null) => found.push({ kind, item: { key: `${id}-${kind}`, lodgeId: id, text, to, code, urgent, due: !urgent ? null : kind === "checks" || kind === "rounds" ? "overdue" : "now" } });
    const group = (kind: string, label: string, to: string, list: { detail: string; code: string }[]) => {
      if (list.length === 1) add(kind, `${label}: ${list[0].detail}`, to, true, list[0].code);
      else if (list.length > 1) add(kind, `${label}: ${list.length}`, to, true);
    };
    group("warning", t("report.unconfirmed"), "/warnings", (h.items.unconfirmed_warnings ?? []).map((w) => ({ detail: w.resident_name, code: w.report_code })));
    group("fridge", t("report.fridgeOut"), "/fridge", (h.items.fridge_alerts ?? []).map((f) => ({ detail: `${f.fridge_name} ${f.temperature}°C`, code: f.report_code })));
    for (const c of withTasks ? [...COUNTS, TASKS] : COUNTS) if (h.counts[c.key] > 0) add(c.key, t(c.label, { n: h.counts[c.key] }), c.to, c.urgent);
  }
  // Por tipo, dos urgentes para os demais; dentro do mesmo tipo, as casas na ordem recebida.
  const items = found.sort((a, b) => ORDER.indexOf(a.kind) - ORDER.indexOf(b.kind)).map((f) => f.item);
  return { items, failed: state.failed, loading: false };
}
