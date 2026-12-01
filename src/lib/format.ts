/** Formatowanie wspolne dla calego interfejsu — polskie konwencje. */

export function formatMoney(value: number | null | undefined): string | null {
  if (value === null || value === undefined) return null;
  return new Intl.NumberFormat("pl-PL", {
    style: "currency",
    currency: "PLN",
    maximumFractionDigits: 0,
  }).format(value);
}

/**
 * Strefa firmy. Serwer na Renderze dziala w UTC, przegladarki w Polsce — bez jawnej
 * strefy spotkanie o 10:00 serwer pokazalby jako 9:00, a dzien liczony kolo polnocy
 * rozjezdzalby sie miedzy serwerem i przegladarka. Daty bez godziny sa zapisane
 * o polnocy UTC, wiec w tej strefie wypadaja tego samego dnia.
 */
export const APP_TIME_ZONE = "Europe/Warsaw";

const DATE_FORMAT = new Intl.DateTimeFormat("pl-PL", { dateStyle: "medium", timeZone: APP_TIME_ZONE });
const DATE_TIME_FORMAT = new Intl.DateTimeFormat("pl-PL", {
  dateStyle: "medium",
  timeStyle: "short",
  timeZone: APP_TIME_ZONE,
});
const TIME_FORMAT = new Intl.DateTimeFormat("pl-PL", { timeStyle: "short", timeZone: APP_TIME_ZONE });
const DAY_KEY_FORMAT = new Intl.DateTimeFormat("en-CA", {
  timeZone: APP_TIME_ZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

export function formatDate(value: Date | string | null | undefined): string {
  if (!value) return "—";
  return DATE_FORMAT.format(new Date(value));
}

/** Godzina w strefie firmy: "10:00". */
export function formatTime(value: Date | string): string {
  return TIME_FORMAT.format(new Date(value));
}

/** Data z godzina: "1 gru 2026, 10:00". */
export function formatDateTime(value: Date | string): string {
  return DATE_TIME_FORMAT.format(new Date(value));
}

/**
 * Zakres od-do: "1–5 gru 2026", "1 gru 2026, 10:00–11:30".
 * Bez godzin liczy sie sam dzien; ten sam dzien na obu koncach to jedna data.
 */
export function formatDateRange(start: Date | string, end: Date | string, withTime: boolean): string {
  const a = new Date(start);
  const b = new Date(end);
  if (!withTime && dayKey(a) === dayKey(b)) return DATE_FORMAT.format(b);
  if (withTime && a.getTime() === b.getTime()) return DATE_TIME_FORMAT.format(a);
  return (withTime ? DATE_TIME_FORMAT : DATE_FORMAT).formatRange(a, b);
}

/** Dzien kalendarzowy w strefie firmy: "2026-12-01". */
export function dayKey(value: Date | string): string {
  return DAY_KEY_FORMAT.format(new Date(value));
}

/** Ile dni do terminu; wartosc ujemna = po terminie. Liczone w dniach kalendarzowych strefy firmy. */
export function daysUntil(value: Date | string | null | undefined): number | null {
  if (!value) return null;
  const target = Date.parse(dayKey(value));
  const today = Date.parse(dayKey(new Date()));
  return Math.round((target - today) / 86_400_000);
}

export function formatHours(value: number | null | undefined): string {
  if (value === null || value === undefined) return "—";
  return `${new Intl.NumberFormat("pl-PL", { maximumFractionDigits: 1 }).format(value)} h`;
}

/**
 * Czy praca zamknieta w terminie.
 *
 * Termin pochodzi z pola daty, wiec jest zapisany o polnocy (`2026-09-06T00:00`),
 * a `completedAt` to znacznik chwili zamkniecia (`2026-09-06T09:00`). Naiwne
 * `completedAt <= dueDate` liczylo wiec kazde zadanie zamkniete w dniu terminu
 * jako spoznione — a to najczestszy przypadek. Porownujemy do konca dnia terminu.
 */
export function isOnTime(completedAt: Date, dueDate: Date): boolean {
  const endOfDueDay = new Date(dueDate);
  endOfDueDay.setHours(23, 59, 59, 999);
  return completedAt <= endOfDueDay;
}

/** Poczatek dnia — dolna granica okien czasowych liczonych w dniach. */
export function startOfDay(date: Date = new Date()): Date {
  const d = new Date(date);
  d.setHours(0, 0, 0, 0);
  return d;
}
