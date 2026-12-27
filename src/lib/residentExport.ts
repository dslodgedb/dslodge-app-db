/** Transforma a exportação de um morador (JSON do banco) em linhas de planilha: seção, registro, campo, valor. */
export function exportRows(data: Record<string, unknown>): string[][] {
  const rows: string[][] = [["Section", "Record", "Field", "Value"]];
  for (const [section, list] of Object.entries(data)) {
    if (!Array.isArray(list)) continue;
    list.forEach((record, i) => {
      for (const [field, value] of Object.entries(record as Record<string, unknown>)) rows.push([section.replace(/_/g, " "), String(i + 1), field.replace(/_/g, " "), String(value ?? "")]);
    });
  }
  return rows;
}
