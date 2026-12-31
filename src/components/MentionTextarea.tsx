import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { useI18n } from "@/i18n";
import { hasMention, insertMention, mentionTrigger, placeLabel, type MentionKind, type MentionTarget, type PickedMention } from "@/lib/mentions";
import { MentionLayer } from "./MentionText";
import { normalizeReportCode, REPORT_CODE_RE } from "@/lib/reportCode";
import { supabase } from "@/lib/supabase";
import { civilDay, formatCivilDate } from "@/lib/time";
import { residentName, staffName, type BedOccupancy } from "@/lib/types";
import { groupByRoom } from "@/lib/useOccupancy";
import type { useStaffList } from "@/lib/useStaffList";

type Report = { id: string; report_code: string; body: string; occurred_at: string };
type Option = PickedMention & { hint: string };
type Trigger = NonNullable<ReturnType<typeof mentionTrigger>>;
const MAX = 6;
const squash = (s: string) => s.toLowerCase().replace(/\s/g, "");

/** Texto do Handover com sugestões: @ pessoa, # quarto ou cama da casa, ! report. Sem sugestões, continua um campo comum. */
export function MentionTextarea({ value, onChange, picked, onPicked, lodgeId, beds: allBeds, staff, label, placeholder, describedBy, rows = 3, autoFocus, excludeEntry, linked = [] }: {
  value: string;
  onChange: (value: string) => void;
  picked: PickedMention[];
  onPicked: (picked: PickedMention[]) => void;
  lodgeId: string;
  beds: BedOccupancy[];
  staff: ReturnType<typeof useStaffList>;
  label: string;
  placeholder?: string;
  describedBy?: string;
  rows?: number;
  autoFocus?: boolean;
  /** O próprio report, quando está sendo editado. */
  excludeEntry?: string;
  /** Vínculos já gravados, para destacar junto dos escolhidos agora. */
  linked?: { kind: MentionKind; label: string | null }[];
}) {
  const { t, locale } = useI18n();
  const ref = useRef<HTMLTextAreaElement>(null);
  const layer = useRef<HTMLDivElement>(null);
  const listId = useId();
  const follow = () => { if (layer.current && ref.current) layer.current.scrollTop = ref.current.scrollTop; };
  useLayoutEffect(follow, [value]);
  // Ao trocar de casa, as camas da anterior ficam na memória até as novas chegarem.
  const beds = useMemo(() => allBeds.filter((b) => b.lodge_id === lodgeId), [allBeds, lodgeId]);
  // Antes de a tela ser pintada: com a troca um quadro depois, quem digita rápido teria letras fora de ordem.
  const caretTo = useRef<number | null>(null);
  useLayoutEffect(() => {
    if (caretTo.current === null) return;
    ref.current?.focus();
    ref.current?.setSelectionRange(caretTo.current, caretTo.current);
    caretTo.current = null;
  }, [value]);
  const [trigger, setTrigger] = useState<Trigger | null>(null);
  const [active, setActive] = useState(0);
  const { reports, failed, unknown } = useReports(lodgeId, trigger?.kind === "!" ? trigger.query : null, excludeEntry);

  // Lugares e reports são de uma casa: ao trocar de casa, os escolhidos deixam de ser vínculo e ficam só como texto.
  const house = useRef(lodgeId);
  useEffect(() => {
    if (house.current === lodgeId) return;
    house.current = lodgeId;
    setTrigger(null);
    if (picked.some((p) => p.kind !== "@")) onPicked(picked.filter((p) => p.kind === "@"));
  }, [lodgeId, picked, onPicked]);

  const options: Option[] = useMemo(() => {
    if (!trigger) return [];
    const { kind, query } = trigger;
    const option = (text: string, hint: string, target: MentionTarget): Option => ({ kind, label: text, hint, target });
    if (kind === "@") {
      const q = query.toLowerCase();
      return [
        ...beds.filter((b) => b.resident_id && residentName(b).toLowerCase().includes(q)).map((b) => option(residentName(b), b.bed_label, { resident_id: b.resident_id! })),
        ...staff.filter((s) => staffName(s).toLowerCase().includes(q)).map((s) => option(staffName(s), s.role, { staff_id: s.id })),
      ].slice(0, MAX);
    }
    if (kind === "!") {
      const q = query.toUpperCase();
      return reports.filter((r) => r.report_code.includes(q)).slice(0, MAX)
        .map((r) => option(r.report_code, `${formatCivilDate(r.occurred_at.length === 10 ? r.occurred_at : civilDay(new Date(r.occurred_at)), locale)} · ${r.body.replace(/\s+/g, " ").slice(0, 60)}`, { ref_entry_id: r.id }));
    }
    const q = squash(query).replace(/^apartment/, "apt");
    const starts = (...names: string[]) => names.some((n) => squash(n).startsWith(q));
    return groupByRoom(beds).flatMap((room) => {
      const name = placeLabel(room.room_kind, room.room_code);
      return [
        ...(starts(name, room.room_code) ? [option(name, t(room.beds.length === 1 ? "handover.bedCountOne" : "handover.bedCount", { n: room.beds.length }), { room_id: room.room_id })] : []),
        ...room.beds.filter((b) => starts(b.bed_label)).map((b) => option(b.bed_label, b.resident_id ? residentName(b) : t("beds.free"), { bed_id: b.bed_id })),
      ];
    }).slice(0, MAX);
  }, [trigger, beds, staff, reports, locale, t]);
  const current = Math.min(active, options.length - 1);
  const status = trigger?.kind === "!" && options.length === 0 ? (unknown ? t("handover.reportUnknown") : failed ? t("handover.reportsFailed") : null) : null;

  function choose(o: Option) {
    if (!trigger) return;
    const next = insertMention(value, ref.current?.selectionStart ?? value.length, trigger, o.label);
    onChange(next.text);
    const { hint: _hint, ...mention } = o;
    const same = JSON.stringify(mention.target);
    // Outra pessoa com o mesmo nome: a escolhida antes só fica se ainda estiver escrita.
    const rest = value.slice(0, trigger.start) + value.slice(ref.current?.selectionStart ?? value.length);
    const kept = picked.filter((p) => JSON.stringify(p.target) !== same && (p.kind !== o.kind || p.label !== o.label || hasMention(rest, p.kind, p.label)));
    onPicked([...kept, mention]);
    setTrigger(null);
    caretTo.current = next.caret;
  }

  function onKeyDown(e: KeyboardEvent) {
    if (e.nativeEvent.isComposing || (!options.length && !status)) return;
    if (e.key === "Escape") {
      e.preventDefault(); // dentro de um diálogo, Esc fecha só o menu
      e.stopPropagation();
      setTrigger(null);
    } else if (!options.length) return;
    else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      setActive((current + (e.key === "ArrowDown" ? 1 : -1) + options.length) % options.length);
    } else if ((e.key === "Enter" && !e.shiftKey) || (e.key === "Tab" && !e.shiftKey)) {
      e.preventDefault();
      choose(options[current]);
    }
  }

  return (
    <div className="composer-input">
      <div className="mention-field">
      <div className="mention-layer" ref={layer} aria-hidden="true"><MentionLayer text={value} picked={[...linked, ...picked]} /></div>
      <textarea
        ref={ref}
        onScroll={follow}
        rows={rows}
        value={value}
        placeholder={placeholder}
        autoFocus={autoFocus}
        role="combobox"
        aria-label={label}
        aria-describedby={describedBy}
        aria-autocomplete="list"
        aria-expanded={options.length > 0}
        aria-controls={options.length ? listId : undefined}
        aria-activedescendant={options.length ? `${listId}-${current}` : undefined}
        onChange={(e) => {
          onChange(e.target.value);
          setTrigger(mentionTrigger(e.target.value, e.target.selectionStart ?? e.target.value.length));
          setActive(0);
        }}
        // Mover o cursor fecha o menu, nunca abre.
        onSelect={(e) => { if (trigger && mentionTrigger(value, e.currentTarget.selectionStart)?.start !== trigger.start) setTrigger(null); }}
        onBlur={() => setTrigger(null)}
        onKeyDown={onKeyDown}
      />
      </div>
      {options.length > 0 && (
        <ul className="mention-menu" role="listbox" id={listId} aria-label={t("handover.suggestions")}>
          {options.map((o, i) => (
            <li key={JSON.stringify(o.target)} id={`${listId}-${i}`} role="option" aria-selected={i === current} className="mention-option"
              onMouseDown={(e) => e.preventDefault()} onClick={() => choose(o)}>
              <span>{o.kind}{o.label}</span>
              <small className="muted">{o.hint}</small>
            </li>
          ))}
        </ul>
      )}
      <div role="status">{status && <p className="mention-menu mention-status">{status}</p>}</div>
    </div>
  );
}

/** Reports para o "!": os dos últimos dias (lidos a cada vez que o menu abre) e, com o código inteiro digitado, qualquer um que a conta possa ver. */
function useReports(lodgeId: string, query: string | null, exclude?: string) {
  const [recent, setRecent] = useState<{ lodgeId: string; list: Report[] | null }>({ lodgeId: "", list: null });
  const [found, setFound] = useState<Record<string, Report | null>>({});
  const open = query !== null;
  const ready = recent.lodgeId === lodgeId && recent.list !== null;

  useEffect(() => {
    if (!open) return;
    let live = true;
    const done = (list: Report[] | null) => { if (live) setRecent((r) => ({ lodgeId, list: list ?? (r.lodgeId === lodgeId ? r.list : null) })); }; // falhou: fica a última lista
    Promise.resolve(supabase.rpc("recent_reports", { p_lodge: lodgeId })).then(({ data, error }) => done(error ? null : ((data ?? []) as Report[])), () => done(null));
    return () => { live = false; };
  }, [open, lodgeId]);

  const list = ready ? recent.list! : [];
  const code = normalizeReportCode(query ?? "");
  const wanted = REPORT_CODE_RE.test(code) && !list.some((r) => r.report_code === code) ? code : null;
  useEffect(() => {
    if (!wanted) return;
    let live = true;
    Promise.resolve(supabase.rpc("report_by_code", { p_code: wanted })).then(({ data, error }) => {
      if (!live || error) return;
      const r = data as { entry_id: string; operational_day: string; body: string } | null;
      setFound((f) => ({ ...f, [wanted]: r && { id: r.entry_id, report_code: wanted, body: r.body, occurred_at: r.operational_day } }));
    }, () => {});
    return () => { live = false; };
  }, [wanted]);

  const older = wanted ? found[wanted] : undefined;
  return useMemo(() => ({
    reports: [...list, ...(older ? [older] : [])].filter((r) => r.id !== exclude),
    failed: recent.lodgeId === lodgeId && recent.list === null,
    unknown: older === null,
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }), [recent, lodgeId, older, exclude]);
}
