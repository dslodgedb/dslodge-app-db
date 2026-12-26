export interface HoursRow { role: string; planned_minutes: number; effective_minutes: number }
export interface HoursTotal { people: number; planned: number; effective: number; difference: number }

/** Soma de todas as pessoas do período. */
export function hoursTotal(rows: HoursRow[]): HoursTotal {
  const planned = rows.reduce((n, r) => n + r.planned_minutes, 0);
  const effective = rows.reduce((n, r) => n + r.effective_minutes, 0);
  return { people: rows.length, planned, effective, difference: effective - planned };
}

/** Subtotal por perfil, na ordem em que os perfis aparecem. */
export function hoursByRole(rows: HoursRow[]): (HoursTotal & { role: string })[] {
  return [...new Set(rows.map((r) => r.role))].map((role) => ({ role, ...hoursTotal(rows.filter((r) => r.role === role)) }));
}
