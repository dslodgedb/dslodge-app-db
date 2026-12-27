/**
 * Dados legais de quem opera o sistema. Só fatos confirmados pelo dono: nunca preencher por suposição.
 * Enquanto faltar um campo obrigatório ou `approved` for false, as páginas legais ficam como rascunho
 * (sem link no app e sem abrir em produção). Ver src/legal/company.test.ts.
 */
export interface Company {
  approved: boolean;
  /** Data em que os textos passam a valer (AAAA-MM-DD). */
  effectiveFrom: string | null;
  legalName: string | null;
  /** Forma jurídica, ex.: "private company limited by shares". */
  legalForm: string | null;
  registrationNumber: string | null;
  /** Ex.: "Ireland". */
  registeredIn: string | null;
  registeredOffice: string | null;
  privacyEmail: string | null;
  phone: string | null;
  /** Opcional: só se houver um encarregado (DPO) nomeado. */
  dpo: string | null;
  /** Opcional: outro órgão que decide junto sobre os dados dos moradores. */
  jointController: string | null;
  retention: { residents: string | null; incidents: string | null; staff: string | null; audit: string | null };
}

export const COMPANY: Company = {
  approved: false,
  effectiveFrom: null,
  legalName: null,
  legalForm: null,
  registrationNumber: null,
  registeredIn: null,
  registeredOffice: null,
  privacyEmail: null,
  phone: null,
  dpo: null,
  jointController: null,
  retention: { residents: null, incidents: null, staff: null, audit: null },
};

const REQUIRED = ["effectiveFrom", "legalName", "legalForm", "registrationNumber", "registeredIn", "registeredOffice", "privacyEmail"] as const;

export function missingFacts(c: Company): string[] {
  return [
    ...REQUIRED.filter((k) => !c[k]?.trim()),
    ...(Object.keys(c.retention) as (keyof Company["retention"])[]).filter((k) => !c.retention[k]?.trim()).map((k) => `retention.${k}`),
  ];
}
export const legalReady = (c: Company = COMPANY) => c.approved && missingFacts(c).length === 0;
