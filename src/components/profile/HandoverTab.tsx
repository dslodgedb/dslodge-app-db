import { useI18n } from "@/i18n";
import { formatDateTime } from "@/lib/time";
import { ReportCodeLink } from "@/components/ReportCodeLink";
import { EarlierEntries, Failed, Loading } from "./LoadState";
import type { HandoverState } from "./types";

/** Todos os registros do residente, inteiros, do mais recente ao mais antigo. */
export function HandoverTab({ handover, houseName }: { handover: HandoverState; houseName?: (id: string) => string }) {
  const { t, locale } = useI18n();
  if (!handover.list) return handover.failed ? <Failed text={t("profile.handoverFailed")} onRetry={handover.load} /> : <Loading />;
  if (handover.list.length === 0) return <p className="muted">{t("profile.handoverEmpty")}</p>;
  return (
    <>
      <ol className="profile-events">
        {handover.list.map((e) => (
          <li key={e.id} className={`profile-event${e.status === "voided" ? " is-voided" : ""}`}>
            <div>
              <p className="profile-event-head"><time>{formatDateTime(e.occurred_at, locale)}</time> <ReportCodeLink code={e.report_code} />{houseName && <span className="muted">{houseName(e.lodge_id)}</span>}</p>
              <p className="profile-event-text">{e.body}</p>
            </div>
          </li>
        ))}
      </ol>
      <EarlierEntries handover={handover} />
    </>
  );
}
