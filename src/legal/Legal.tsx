import { Link, Navigate, useParams } from "react-router-dom";
import { useI18n } from "@/i18n";
import { formatCivilDate } from "@/lib/time";
import { COMPANY, legalReady, missingFacts } from "./company";
import { legalDocs, type Block, type LegalSlug } from "./text";

const SLUGS: LegalSlug[] = ["privacy", "cookies", "terms", "accessibility"];
const LABEL = { privacy: "legal.privacy", cookies: "legal.cookies", terms: "legal.terms", accessibility: "legal.accessibility" } as const;

/** Links legais (login, menu da conta e formulários). Só aparecem com os dados da empresa preenchidos e aprovados. */
export function LegalLinks({ force = false }: { force?: boolean }) {
  const { t } = useI18n();
  if (!force && !legalReady()) return null;
  return (
    <nav className="legal-links" aria-label={t("legal.title")}>
      {SLUGS.map((s) => <Link key={s} to={`/legal/${s}`}>{t(LABEL[s])}</Link>)}
    </nav>
  );
}

const Item = ({ b }: { b: Block }) => typeof b === "string" ? <p>{b}</p> : "list" in b
  ? <ul>{b.list.map((x) => <li key={x}>{x}</li>)}</ul>
  : (
    <div className="legal-table" tabIndex={0} role="region" aria-label={b.table.head.join(", ")}>
      <table><thead><tr>{b.table.head.map((h) => <th key={h} scope="col">{h}</th>)}</tr></thead>
        <tbody>{b.table.rows.map((r) => <tr key={r[0]}>{r.map((x, i) => i === 0 ? <th key={i} scope="row">{x}</th> : <td key={i}>{x}</td>)}</tr>)}</tbody></table>
    </div>
  );

/** Página pública: abre com ou sem login. Rascunho só abre em desenvolvimento. */
export function LegalPage({ preview = import.meta.env.DEV }: { preview?: boolean }) {
  const { slug } = useParams();
  const { t, locale } = useI18n();
  const ready = legalReady();
  if (!SLUGS.includes(slug as LegalSlug) || (!ready && !preview)) return <Navigate to="/" replace />;
  const doc = legalDocs(COMPANY)[slug as LegalSlug];
  return (
    <main className="legal-page">
      <p><Link to="/">{t("legal.back")}</Link></p>
      {!ready && <p className="notice notice-warning" role="status">{t("legal.draft", { missing: missingFacts(COMPANY).join(", ") || "approval" })}</p>}
      <h1>{doc.title}</h1>
      {ready && COMPANY.effectiveFrom && <p className="muted">{t("legal.effective", { date: formatCivilDate(COMPANY.effectiveFrom, locale) })}</p>}
      <p>{doc.intro}</p>
      {doc.sections.map((s) => <section key={s.heading}><h2>{s.heading}</h2>{s.blocks.map((b, i) => <Item key={i} b={b} />)}</section>)}
      <LegalLinks force />
    </main>
  );
}
