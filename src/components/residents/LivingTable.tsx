import { Link } from "react-router-dom";
import { useI18n } from "@/i18n";
import type { OccupiedBed, StayWarnings, WarningMap } from "@/lib/residentsList";
import { roomLabel } from "@/lib/rooms";
import { formatNamedDate } from "@/lib/time";
import { residentName, surnameFirst } from "@/lib/types";
import { useToast } from "@/components/Toast";
import { SortHeader } from "@/components/SortHeader";
import type { Sort, SortKey } from "@/lib/residentsSort";
import { RowMenu } from "./RowMenu";

/** Quantidade por escrito: a cor só reforça. Um Final Warning vem da decisão formal, nunca da contagem. */
function WarningCell({ b, w, onOpen }: { b: OccupiedBed; w: WarningMap | undefined; onOpen: () => void }) {
  const { t } = useI18n();
  if (w === undefined) return <span className="muted">…</span>;
  if (w === null) return <span className="muted">{t("residents.unavailable")}</span>;
  const s: StayWarnings | undefined = b.stay_id ? w.get(b.stay_id) : undefined;
  if (!s && !b.final_warning) return <span className="muted">—</span>;
  const danger = !!s?.final || !!b.final_warning;
  const label = !s ? t("residents.finalOnRecord") : s.final ? t("residents.finalWarnings", { n: s.total }) : s.total === 1 ? t("residents.oneWarning") : t("residents.manyWarnings", { n: s.total });
  const full = s && !s.final && b.final_warning ? `${label} · ${t("residents.finalOnRecord")}` : label;
  return (
    <Link className={`tag res-warn${danger ? " tag-danger" : " tag-warn"}`} to={`/residents/${b.resident_id}?tab=warnings`} onClick={(e) => { e.stopPropagation(); if (!e.metaKey && !e.ctrlKey) { e.preventDefault(); onOpen(); } }}
      aria-label={t("residents.openWarnings", { label: full, name: residentName(b) })}>{full}</Link>
  );
}

export function LivingTable({ rows, warnings, houseName, sort, onSort, onOpen }: {
  rows: OccupiedBed[];
  /** undefined enquanto carrega; null se falhou. */
  warnings: WarningMap | undefined;
  /** Só quando a lista mistura casas. */
  houseName?: (id: string) => string;
  sort: Sort;
  onSort: (key: SortKey) => void;
  onOpen: (residentId: string, query?: string) => void;
}) {
  const { t } = useI18n();
  const toast = useToast();
  const head = { sort, onSort };
  async function copy(passId: string) {
    try { await navigator.clipboard.writeText(passId); toast.success(t("residents.passIdCopied")); } catch { toast.error(t("residents.copyFailed")); }
  }
  return (
    <table className="table table-cards res-table">
      <thead>
        <tr>
          <SortHeader sortKey="bed" {...head}>{t("residents.bed")}</SortHeader>
          <SortHeader sortKey={sort.key === "last" ? "last" : "first"} {...head}>{t("residents.name")}</SortHeader>
          <SortHeader sortKey="pass" {...head}>{t("residents.passId")}</SortHeader>
          <SortHeader sortKey="dob" {...head}>{t("residents.dateOfBirth")}</SortHeader>
          {houseName && <th>{t("residents.lodge")}</th>}
          <SortHeader sortKey="since" {...head}>{t("residents.residentSince")}</SortHeader>
          <th>{t("residents.warningsCol")}</th>
          <th><span className="sr-only">{t("app.actions")}</span></th>
        </tr>
      </thead>
      <tbody>
        {rows.map((b, i) => (
          <tr key={b.bed_id} className={`clickable${sort.key === "bed" && i > 0 && rows[i - 1].room_id !== b.room_id ? " new-room" : ""}`} onClick={() => onOpen(b.resident_id)}>
            <td className="room-cell"><span title={roomLabel(t, b.room_kind, b.room_code)}>{b.bed_label}</span></td>
            <td className="cell-main">
              <Link to={`/residents/${b.resident_id}`} data-resident={b.resident_id} onClick={(e) => { if (e.metaKey || e.ctrlKey) e.stopPropagation(); else e.preventDefault(); }}>{sort.key === "last" ? surnameFirst(b) : residentName(b)}</Link>
              {b.stay_status === "out_pending" && <span className="tag">{t("residents.stayOutPending")}</span>}
            </td>
            <td className="mono">{b.pass_id || "—"}</td>
            <td>{formatNamedDate(b.date_of_birth) || "—"}</td>
            {houseName && <td>{houseName(b.lodge_id)}</td>}
            <td data-label={t("residents.residentSince")}>{formatNamedDate(b.resident_since ?? b.admitted_at)}</td>
            <td className="res-warn-cell"><WarningCell b={b} w={warnings} onOpen={() => onOpen(b.resident_id, "?tab=warnings")} /></td>
            <td className="res-menu-cell">
              <RowMenu label={t("residents.moreFor", { name: residentName(b) })} items={[
                { key: "view", label: t("residents.viewProfile"), onSelect: () => onOpen(b.resident_id) },
                ...(b.pass_id ? [{ key: "copy", label: t("residents.copyPassId"), onSelect: () => void copy(b.pass_id!) }] : []),
                { key: "warn", label: t("warnings.record"), onSelect: () => onOpen(b.resident_id, "?tab=warnings") },
              ]} />
            </td>
          </tr>
        ))}
        {rows.length === 0 && <tr><td colSpan={houseName ? 8 : 7} className="muted">{t("residents.empty")}</td></tr>}
      </tbody>
    </table>
  );
}
