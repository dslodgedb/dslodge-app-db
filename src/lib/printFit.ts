/** Altura útil de uma A4 em pé: 297 − 16 de margem − 15 de folga para o cabeçalho e o rodapé que o navegador acrescenta. */
export const PAGE_MM = 266;
const down = (n: number) => Math.floor(n * 100) / 100;

/** Altura da linha e tamanho da letra para `rows` linhas caberem numa página com `fixedMm` de títulos e notas. */
export function fitPage(rows: number, fixedMm: number, blankWanted = 0): { rowMm: number; fontPt: number; blanks: number } {
  const free = PAGE_MM - fixedMm;
  let blanks = blankWanted;
  // Linhas em branco cedem antes das camas: abaixo de 4,2 mm fica difícil marcar à mão.
  while (blanks > 0 && free / (rows + blanks) < 4.2) blanks -= 1;
  const rowMm = Math.min(7, down(free / Math.max(1, rows + blanks)));
  const fontPt = rowMm >= 5.6 ? 9.5 : rowMm >= 4.6 ? 8.5 : rowMm >= 3.9 ? 7.5 : down(rowMm * 1.9);
  return { rowMm, fontPt, blanks };
}
