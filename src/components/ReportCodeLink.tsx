import { Link } from "react-router-dom";
import { reportHref } from "@/lib/reportCode";

/** Código do report, clicável: abre o Handover no dia do fato, com a entrada em destaque. */
export function ReportCodeLink({ code }: { code: string }) {
  return (
    <Link className="report-code" to={reportHref(code)} onClick={(e) => e.stopPropagation()} aria-label={`Report ${code}`}>
      {code}
    </Link>
  );
}
