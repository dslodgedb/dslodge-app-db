import { LoadFailed } from "@/components/LoadFailed";
import { PrintPage } from "@/components/PrintPage";
import { useCallback, useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { useAuth } from "@/auth/AuthProvider";
import { useI18n } from "@/i18n";
import { supabase } from "@/lib/supabase";
import { fitPage } from "@/lib/printFit";
import { roomLabel } from "@/lib/rooms";
import { formatCivilDate } from "@/lib/time";
import { residentName } from "@/lib/types";
import { ITEM_LABEL, LINEN_ITEMS, type LinenRow } from "./Linen";

/** Folha de ronda em branco para o Float e o Cleaner marcarem à mão; o lançamento no sistema vem depois. */
export function LinenPrint() {
  const { t, locale } = useI18n();
  const { lodges } = useAuth();
  const [params] = useSearchParams();
  const lodge = lodges.find((l) => l.id === params.get("lodge"));
  const week = params.get("week") ?? "";
  const [rows, setRows] = useState<LinenRow[]>([]);
  const [start, setStart] = useState("");
  const [failed, setFailed] = useState(false);
  const lodgeId = lodge?.id;
  const load = useCallback(async () => {
    if (!week || !lodgeId) return;
    setFailed(false);
    const [sheet, weeks] = await Promise.all([supabase.rpc("linen_sheet", { p_week: week }), supabase.rpc("linen_weeks_list", { p_lodge: lodgeId })]);
    if (sheet.error || weeks.error) return setFailed(true);
    setStart(((weeks.data ?? []) as { id: string; week_start: string }[]).find((w) => w.id === week)?.week_start ?? "");
    setRows((sheet.data ?? []) as LinenRow[]);
  }, [week, lodgeId]);
  useEffect(() => void load(), [load]);
  useEffect(() => {
    if (rows.length === 0) return;
    const h = window.setTimeout(() => window.print?.(), 400);
    return () => window.clearTimeout(h);
  }, [rows]);
  if (!lodge) return null;
  if (failed) return <LoadFailed onRetry={() => load()} />;
  const fit = fitPage(rows.length + LINEN_ITEMS.length + 1, 34); // camas, itens e o título dos totais
  return (
    <PrintPage rowMm={fit.rowMm} fontPt={fit.fontPt}>
      <header className="print-header">
        <div>
          <h1>{t("linen.printTitle", { lodge: lodge.name })}</h1>
          <div>{start ? formatCivilDate(start, locale) : ""}</div>
        </div>
      </header>
      <p className="print-note">{t("linen.printNote")}</p>
      <table className="print-table print-beds">
        <colgroup><col style={{ width: "16mm" }} /><col />{LINEN_ITEMS.map((i) => <col key={i} style={{ width: "24mm" }} />)}</colgroup>
        <thead>
          <tr>
            <th>{t("linen.bed")}</th>
            <th>{t("linen.resident")}</th>
            {LINEN_ITEMS.map((i) => <th key={i}>{t(ITEM_LABEL[i])}</th>)}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, idx) => (
            <tr key={r.linen_bed_id} className={idx === 0 || rows[idx - 1].room_code !== r.room_code ? "room-start" : ""}>
              <td className="print-room" title={roomLabel(t, r.room_kind, r.room_code)}>{r.bed_label}</td>
              <td>{r.resident_id ? <span className="print-name"><strong>{residentName({ first_name: r.first_name ?? "", last_name: r.last_name ?? "" })}</strong></span> : <em>{t("linen.emptyBed")}</em>}</td>
              {LINEN_ITEMS.map((i) => <td key={i} className="print-box" />)}
            </tr>
          ))}
        </tbody>
      </table>
      <h2 className="print-subtitle">{t("linen.totals")}</h2>
      <table className="print-table print-totals">
        <thead>
          <tr><th>{t("linen.item")}</th><th>{t("linen.received")}</th><th>{t("linen.sent")}</th></tr>
        </thead>
        <tbody>
          {LINEN_ITEMS.map((i) => <tr key={i}><td>{t(ITEM_LABEL[i])}</td><td className="print-blank" /><td className="print-blank" /></tr>)}
        </tbody>
      </table>
    </PrintPage>
  );
}
