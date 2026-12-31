/**
 * Tempo no DS Lodge (spec s.9, s.15.2):
 * - o banco guarda UTC; a tela mostra sempre o horário de Dublin;
 * - o "dia operacional" vai das 07h de um dia às 07h do seguinte (Dublin);
 * - o formato de data e número segue o idioma do usuário.
 */
export const DUBLIN = "Europe/Dublin";
export const OPERATIONAL_DAY_START_HOUR = 7;

type Parts = { year: number; month: number; day: number; hour: number; minute: number; second: number };

const partsFormatter = new Intl.DateTimeFormat("en-GB", {
  timeZone: DUBLIN,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hourCycle: "h23",
});

export function dublinParts(date: Date): Parts {
  const values: Record<string, number> = {};
  for (const part of partsFormatter.formatToParts(date)) {
    if (part.type !== "literal") values[part.type] = Number(part.value);
  }
  return {
    year: values.year,
    month: values.month,
    day: values.day,
    hour: values.hour,
    minute: values.minute,
    second: values.second,
  };
}

/** Diferença (ms) entre o relógio de parede de Dublin e UTC num instante. */
function dublinOffsetMs(date: Date): number {
  const p = dublinParts(date);
  const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
  return asUtc - Math.floor(date.getTime() / 1000) * 1000;
}

/**
 * Converte um horário de parede de Dublin (ex.: 2026-03-29 07:00) no instante UTC.
 * Horários que não existem (salto da primavera) avançam para o primeiro existente.
 */
export function dublinWallTimeToDate(isoDay: string, time: string): Date {
  const [year, month, day] = isoDay.split("-").map(Number);
  const [hour, minute = 0] = time.split(":").map(Number);
  const guess = Date.UTC(year, month - 1, day, hour, minute);
  let result = new Date(guess - dublinOffsetMs(new Date(guess)));
  const check = dublinParts(result);
  if (check.hour !== hour || check.minute !== minute) {
    result = new Date(guess - dublinOffsetMs(result));
  }
  return result;
}

export function isoDay(year: number, month: number, day: number): string {
  return `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

export function addDays(day: string, amount: number): string {
  const [y, m, d] = day.split("-").map(Number);
  const date = new Date(Date.UTC(y, m - 1, d + amount));
  return isoDay(date.getUTCFullYear(), date.getUTCMonth() + 1, date.getUTCDate());
}

/** Dia operacional (YYYY-MM-DD) a que pertence um instante. Igual a public.operational_day() no banco. */
export function operationalDay(date: Date): string {
  const p = dublinParts(date);
  const day = isoDay(p.year, p.month, p.day);
  return p.hour < OPERATIONAL_DAY_START_HOUR ? addDays(day, -1) : day;
}

export function operationalDayBounds(day: string): { start: Date; end: Date } {
  return {
    start: dublinWallTimeToDate(day, "07:00"),
    end: dublinWallTimeToDate(addDays(day, 1), "07:00"),
  };
}

/** Data (YYYY-MM-DD) do instante no relógio de Dublin — o Handover vai de 00:00 a 23:59, sem a regra das 07:00. */
export function civilDay(date: Date): string {
  const p = dublinParts(date);
  return isoDay(p.year, p.month, p.day);
}

export function civilDayBounds(day: string): { start: Date; end: Date } {
  return { start: dublinWallTimeToDate(day, "00:00"), end: dublinWallTimeToDate(addDays(day, 1), "00:00") };
}

export type Shift = "day" | "night";

/** Turno Day 07h–19h, Night 19h–07h (glossário). */
export function shiftOf(date: Date, dayStartHour = 7, nightStartHour = 19): Shift {
  const { hour } = dublinParts(date);
  return hour >= dayStartHour && hour < nightStartHour ? "day" : "night";
}

/** Data em formato numérico do idioma (en-IE: dd/mm/aaaa), no horário de Dublin. */
export function formatDate(date: Date | string, locale: string): string {
  return new Intl.DateTimeFormat(locale, {
    timeZone: DUBLIN,
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  }).format(typeof date === "string" ? new Date(date) : date);
}

/** Hora 24h no horário de Dublin. */
export function formatTime(date: Date | string, locale: string, withSeconds = false): string {
  return new Intl.DateTimeFormat(locale, {
    timeZone: DUBLIN,
    hour: "2-digit",
    minute: "2-digit",
    second: withSeconds ? "2-digit" : undefined,
    hourCycle: "h23",
  }).format(typeof date === "string" ? new Date(date) : date);
}

export function formatDateTime(date: Date | string, locale: string): string {
  return `${formatDate(date, locale)} ${formatTime(date, locale)}`;
}

/** Relógio do topo: dia da semana, data e hora com segundos (s.15.2). */
export function formatClock(date: Date, locale: string): { weekday: string; date: string; time: string } {
  const raw = new Intl.DateTimeFormat(locale, { timeZone: DUBLIN, weekday: "long" }).format(date);
  const weekday = raw.charAt(0).toLocaleUpperCase(locale) + raw.slice(1);
  return { weekday, date: formatDate(date, locale), time: formatTime(date, locale, true) };
}

/** Data curta com o mês por extenso, em Dublin: 30 Dec 2026. */
export function formatShortDate(date: Date, locale: string): string {
  return new Intl.DateTimeFormat(locale, { timeZone: DUBLIN, day: "numeric", month: "short", year: "numeric" }).format(date);
}

/** Data civil (sem hora), ex.: data de nascimento. Não passa por fuso. */
export function formatCivilDate(isoDate: string | null | undefined, locale: string): string {
  if (!isoDate) return "";
  const [y, m, d] = isoDate.split("-").map(Number);
  return new Intl.DateTimeFormat(locale, { timeZone: "UTC", day: "2-digit", month: "2-digit", year: "numeric" }).format(
    new Date(Date.UTC(y, m - 1, d)),
  );
}

/** Valor para <input type="datetime-local"> no horário de Dublin. */
export function toDublinInputValue(date: Date): string {
  const p = dublinParts(date);
  return `${isoDay(p.year, p.month, p.day)}T${String(p.hour).padStart(2, "0")}:${String(p.minute).padStart(2, "0")}`;
}

/** Lê um <input type="datetime-local"> como horário de Dublin. */
export function fromDublinInputValue(value: string): Date | null {
  const match = /^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})/.exec(value);
  if (!match) return null;
  return dublinWallTimeToDate(match[1], match[2]);
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** "25 Sep 2026": mês por extenso evita ler dia/mês trocado. Aceita instante (relógio de Dublin) ou data civil. */
export function formatNamedDate(value: string | null | undefined): string {
  if (!value) return "";
  const [y, m, d] = (value.length === 10 ? value : civilDay(new Date(value))).split("-");
  return `${d} ${MONTHS[Number(m) - 1]} ${y}`;
}

/** Data digitada (DD/MM/YYYY, só os dígitos, ou ISO colado) → YYYY-MM-DD; null se não existir no calendário. */
export function parseDay(text: string): string | null {
  const iso = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text.trim());
  const m = iso ? [iso[3], iso[2], iso[1]] : /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(text.trim())?.slice(1) ?? /^(\d{2})(\d{2})(\d{4})$/.exec(text.trim())?.slice(1);
  if (!m) return null;
  const [d, mo, y] = m.map(Number);
  const real = new Date(Date.UTC(y, mo - 1, d));
  if (y < 1900 || y > 2199 || real.getUTCMonth() !== mo - 1 || real.getUTCDate() !== d) return null;
  return isoDay(y, mo, d);
}

/** Hora digitada de 24 h (19:00, 7:05, 1900) → HH:MM; null se não existir. */
export function parseTime(text: string): string | null {
  const m = /^(\d{1,2})[:.](\d{2})(?::\d{2})?$/.exec(text.trim()) ?? /^(\d{2})(\d{2})$/.exec(text.trim());
  if (!m || Number(m[1]) > 23 || Number(m[2]) > 59) return null;
  return `${m[1].padStart(2, "0")}:${m[2]}`;
}
