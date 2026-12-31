import type { ReactNode } from "react";
import { ArrowDown, ArrowUp } from "lucide-react";
import type { Sort, SortKey } from "@/lib/residentsSort";

/** Cabeçalho que ordena a lista; a seta só aparece na coluna em uso. */
export function SortHeader({ sortKey, sort, onSort, children }: { sortKey: SortKey; sort: Sort; onSort: (key: SortKey) => void; children: ReactNode }) {
  const on = sort.key === sortKey;
  const Arrow = sort.dir === "asc" ? ArrowUp : ArrowDown;
  return (
    <th aria-sort={on ? (sort.dir === "asc" ? "ascending" : "descending") : "none"}>
      <button type="button" className={`sort-head${on ? " is-on" : ""}`} onClick={() => onSort(sortKey)}>
        {children}{on && <Arrow size={12} aria-hidden="true" />}
      </button>
    </th>
  );
}
