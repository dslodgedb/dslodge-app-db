import type { WarningFilter } from "./residentsList";
import type { Sort } from "./residentsSort";

export type ResidentsView = {
  tab: "current" | "former"; /** Casa ativa no topo quando a pessoa saiu da lista. */ house: string; lodge: string; term: string; room: string; warnings: WarningFilter; sort: Sort; scroll: number; focusId: string | null;
};

// Só na memória: a busca pode ter um nome ou PASS ID, que não deve ir para o endereço nem ficar gravado no navegador.
let saved: { staffId: string; view: ResidentsView } | null = null;

export function saveResidentsView(staffId: string, view: ResidentsView): void {
  saved = { staffId, view };
}
/** Lê sem consumir (o React pode desenhar a tela mais de uma vez antes de mostrá-la). */
export function peekResidentsView(staffId: string): ResidentsView | null {
  return saved?.staffId === staffId ? saved.view : null;
}
/** Lê e apaga; o estado de outra conta é descartado. */
export function takeResidentsView(staffId: string): ResidentsView | null {
  const view = peekResidentsView(staffId);
  saved = null;
  return view;
}
