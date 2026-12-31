import type { CSSProperties, ReactNode } from "react";
import { useI18n } from "@/i18n";

/** Folha de uma página A4 em pé. O tamanho da linha vem de fitPage; o @page só vale enquanto esta folha está aberta. */
export function PrintPage({ rowMm, fontPt, children }: { rowMm: number; fontPt: number; children: ReactNode }) {
  const { t } = useI18n();
  return (
    <div className="print-sheet print-page" style={{ "--row": `${rowMm}mm`, "--font": `${fontPt}pt` } as CSSProperties}>
      <style>{"@page{size:A4 portrait;margin:8mm}"}</style>
      <p className="no-print muted small-text">{t("app.printOnePage")}</p>
      {children}
    </div>
  );
}
