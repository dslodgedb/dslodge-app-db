import { useCallback, useEffect, useState } from "react";
import { useParams } from "react-router-dom";
import { LoadFailed } from "@/components/LoadFailed";
import { Notice } from "@/components/Notice";
import { PrintPage } from "@/components/PrintPage";
import type { Resident, Stay } from "@/components/profile/types";
import { ReceiptSheet } from "@/components/residents/ReceiptSheet";
import { useI18n } from "@/i18n";
import { groupStays } from "@/lib/stayHistory";
import { supabase } from "@/lib/supabase";
import { civilDay, formatCivilDate } from "@/lib/time";
import { residentName } from "@/lib/types";

/** O modelo e o logo são os mesmos nas duas casas: só muda o nome na linha das regras. */
const RULES = {
  AMIENS: "47/48 Amiens House Rules and Accommodation Standards Policy",
  CONNOLLY: "Connolly Lodge House Rules and Accommodation Standards Policy",
} as const;
/** Frases copiadas do formulário em papel: são do documento, não da interface. */
const PAPER = {
  accept: "By ticking below, you accept that staff have outlined fully the information regarding the following documents.",
  peep: "In the case of an emergency our staff need to be able to best help you. To do this we need to know if you require assistance in any of the below areas:",
  sign: "Please sign below",
};
const DOCUMENTS = ["checkin.guideline", "checkin.booklet", "checkin.fire"] as const;
const PEEP = ["checkin.physical", "checkin.intellectual", "checkin.visual", "checkin.hearing"] as const;
const ITEMS = ["checkin.towel", "checkin.blanket", "checkin.pillow", "checkin.pillowCase", "checkin.bedSheet", "checkin.mug"] as const;

const Ticks = ({ labels, inline = false }: { labels: string[]; inline?: boolean }) => (
  <ul className={`checkin-ticks${inline ? " is-inline" : ""}`}>
    {labels.map((label) => <li key={label}><span className="checkin-box" aria-hidden="true" /><span>{label}</span></li>)}
  </ul>
);
const Lines = ({ rows, className }: { rows: [string, string][]; className: string }) => (
  <dl className={className}>
    {rows.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
  </dl>
);

/** Duas folhas, grampeadas depois: o Check-In com os dados do residente e o recibo da DRHE. No Check-In, documentos, P.E.E.P, itens, telefone e assinaturas são preenchidos à mão. */
export function CheckInSheet() {
  const { t, locale } = useI18n();
  const { id = "" } = useParams();
  const [profile, setProfile] = useState<{ resident: Resident; stays: Stay[] } | null>(null);
  const [failed, setFailed] = useState(false);
  const [logoDone, setLogoDone] = useState(false); // carregou ou falhou: a folha vale também sem a imagem
  const [letterheadDone, setLetterheadDone] = useState(false);
  const load = useCallback(async () => {
    setFailed(false);
    const { data, error } = await supabase.rpc("open_resident_profile", { p_resident: id });
    if (error || !data) return setFailed(true);
    setProfile(data as { resident: Resident; stays: Stay[] });
  }, [id]);
  useEffect(() => void load(), [load]);

  const episode = profile ? groupStays(profile.stays).find((e) => e.current) : undefined;
  const lodgeCode = episode?.beds[0].lodge_code as keyof typeof RULES | undefined;
  const rules = lodgeCode && RULES[lodgeCode];
  const ready = !!rules && logoDone && letterheadDone;
  useEffect(() => {
    if (!ready) return;
    const h = window.setTimeout(() => window.print?.(), 400);
    return () => window.clearTimeout(h);
  }, [ready]);

  if (failed) return <LoadFailed onRetry={load} />;
  if (!profile) return null;
  if (!episode || !lodgeCode || !rules) return <Notice kind="warning">{t("checkin.noStay")}</Notice>;
  const { resident } = profile;
  return (
    <PrintPage rowMm={8} fontPt={11} note={t("checkin.twoPages")}>
      <div className="checkin-sheet">
        <header>
          <img src="/logo.png" alt="" role="img" onLoad={() => setLogoDone(true)} onError={() => setLogoDone(true)} />
          <h1>{t("checkin.title")}</h1>
        </header>
        <Lines className="checkin-fields" rows={[
          [t("checkin.resident"), residentName(resident)],
          [t("checkin.dob"), resident.date_of_birth ? formatCivilDate(resident.date_of_birth, locale) : ""],
          [t("checkin.passId"), resident.pass_id ?? ""],
          [t("checkin.room"), episode.beds[0].bed_label],
          [t("checkin.date"), formatCivilDate(civilDay(new Date(episode.since)), locale)],
          [t("checkin.contact"), ""],
        ]} />
        <p>{PAPER.accept}</p>
        <Ticks labels={[...DOCUMENTS.map((k) => t(k)), rules]} />
        <h2>{t("checkin.peep")}</h2>
        <p>{PAPER.peep}</p>
        <Ticks labels={PEEP.map((k) => t(k))} />
        <h2>{t("checkin.items")}</h2>
        <Ticks inline labels={ITEMS.map((k) => t(k))} />
        <h2>{PAPER.sign}</h2>
        <Lines className="checkin-sign" rows={[[t("checkin.resident"), ""], [t("checkin.staff"), ""]]} />
      </div>
      <ReceiptSheet lodgeCode={lodgeCode} unit={episode.beds[0].bed_label} resident={residentName(resident)} onLetterhead={() => setLetterheadDone(true)} />
    </PrintPage>
  );
}
