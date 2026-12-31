export type SortKey = "bed" | "first" | "last" | "dob" | "pass" | "since" | "exit";
export type Sort = { key: SortKey; dir: "asc" | "desc" };
export const LIVING_SORT: Sort = { key: "bed", dir: "asc" };
export const FORMER_SORT: Sort = { key: "exit", dir: "desc" };

/** Ignora acento e maiúsculas; número conta como número ("9886" antes de "18182"). */
const order = new Intl.Collator("en-IE", { sensitivity: "base", numeric: true });

/** Vazios ficam no fim nas duas direções. */
export function sortResidents<T>(rows: T[], sort: Sort, get: (row: T, key: SortKey) => string | null): T[] {
  return rows
    .map((row) => ({ row, v: get(row, sort.key)?.trim() || null }))
    .sort((a, b) => (a.v === null || b.v === null ? Number(a.v === null) - Number(b.v === null) : sort.dir === "asc" ? order.compare(a.v, b.v) : order.compare(b.v, a.v)))
    .map((x) => x.row);
}

/** A mesma coluna inverte; outra começa em ordem crescente, menos a saída, que começa pela mais recente. */
export function nextSort(now: Sort, key: SortKey): Sort {
  if (now.key === key) return { key, dir: now.dir === "asc" ? "desc" : "asc" };
  return { key, dir: key === "exit" ? "desc" : "asc" };
}
