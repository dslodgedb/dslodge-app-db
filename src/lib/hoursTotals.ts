export interface HoursRow { role: string; planned_minutes: number; effective_minutes: number }
export interface HoursTotal { people: number; planned: number; effective: number; difference: number }

/** Soma de todas as pessoas do período. */
export function hoursTotal(rows: HoursRow[]): HoursTotal {
  const planned = rows.reduce((n, r) => n + r.planned_minutes, 0);
  const effective = rows.reduce((n, r) => n + r.effective_minutes, 0);
  return { people: rows.length, planned, effective, difference: effective - planned };
}

export interface ReviewedShift {
  staff_id: string; hours_status: string; opened_at: string; closed_at: string;
  rota_starts_at: string | null; rota_ends_at: string | null; confirmed_start: string | null; confirmed_end: string | null;
}
/** O horário que conta: depois de confirmado, o do turno do Roster; antes, o que foi aberto e encerrado no Handover. */
export const shiftTimes = (r: ReviewedShift) => r.hours_status === "confirmed"
  ? { start: r.rota_starts_at ?? r.confirmed_start ?? r.opened_at, end: r.rota_ends_at ?? r.confirmed_end ?? r.closed_at }
  : { start: r.opened_at, end: r.closed_at };

/** Minutos confirmados pelo Manager, por pessoa, só o que cai dentro do período. Turno por confirmar não conta. */
export function confirmedMinutes(shifts: ReviewedShift[], from: Date, to: Date): Map<string, number> {
  const sum = new Map<string, number>();
  for (const s of shifts.filter((x) => x.hours_status === "confirmed")) {
    const { start, end } = shiftTimes(s);
    const ms = Math.min(Date.parse(end), to.getTime()) - Math.max(Date.parse(start), from.getTime());
    if (ms > 0) sum.set(s.staff_id, (sum.get(s.staff_id) ?? 0) + Math.round(ms / 60_000));
  }
  return sum;
}

/** Subtotal por perfil, na ordem em que os perfis aparecem. */
export function hoursByRole(rows: HoursRow[]): (HoursTotal & { role: string })[] {
  return [...new Set(rows.map((r) => r.role))].map((role) => ({ role, ...hoursTotal(rows.filter((r) => r.role === role)) }));
}
