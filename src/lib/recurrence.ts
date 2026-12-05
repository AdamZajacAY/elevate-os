/**
 * Powtarzanie zadan, spotkan i calli — czysta logika reguly, wspolna dla serwera i formularzy.
 *
 * Regula liczy sie w datach lokalnych (Polska): spotkanie o 10:00 zostaje o 10:00 takze
 * po zmianie czasu letniego. Daty sa napisami "RRRR-MM-DD", zeby arytmetyka dni nie
 * zalezala od strefy maszyny, na ktorej dziala kod.
 */

export const RECURRENCE_FREQUENCIES = ["DAILY", "WEEKLY", "MONTHLY"] as const;
export type RecurrenceFrequency = (typeof RECURRENCE_FREQUENCIES)[number];

export type RecurrenceRule = {
  frequency: RecurrenceFrequency;
  /** Co ile jednostek: 1 = co tydzien, 2 = co dwa tygodnie. */
  interval: number;
  /** Dni tygodnia dla WEEKLY: 1 = poniedzialek ... 7 = niedziela. */
  weekdays: number[] | null;
  /** Ostatni dzien serii (wlacznie) albo null. */
  until: string | null;
  /** Liczba wystapien lacznie z pierwszym albo null. */
  count: number | null;
};

export const TIME_ZONE = "Europe/Warsaw";

/** Na ile dni do przodu istnieja gotowe wystapienia — dalej powstaja same, z uplywem czasu. */
export const HORIZON_DAYS: Record<RecurrenceFrequency, number> = {
  DAILY: 7,
  WEEKLY: 35,
  MONTHLY: 62,
};

/**
 * Najwyzej tyle nadchodzacych wystapien naraz — "w dni robocze" przy 5-tygodniowym
 * horyzoncie dawaloby 25 pozycji, a wystarczy pare tygodni naprzod.
 */
export const MAX_AHEAD = 10;

export const MAX_INTERVAL = 52;
export const MAX_COUNT = 366;

// ── daty "RRRR-MM-DD" ───────────────────────────────────────────────────────

const DAY_MS = 86_400_000;

function toUtcMs(ymd: string): number {
  const [y, m, d] = ymd.split("-").map(Number);
  return Date.UTC(y, m - 1, d);
}

function fromUtcMs(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

export function addDays(ymd: string, days: number): string {
  return fromUtcMs(toUtcMs(ymd) + days * DAY_MS);
}

/** Dzien tygodnia ISO: 1 = poniedzialek ... 7 = niedziela. */
export function isoWeekday(ymd: string): number {
  const dow = new Date(toUtcMs(ymd)).getUTCDay();
  return dow === 0 ? 7 : dow;
}

function daysInMonth(year: number, month0: number): number {
  return new Date(Date.UTC(year, month0 + 1, 0)).getUTCDate();
}

// ── strefa czasowa ──────────────────────────────────────────────────────────

function zoneOffsetMs(instant: Date, timeZone: string): number {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).formatToParts(instant);
  const get = (type: string) => Number(parts.find((p) => p.type === type)?.value);
  const asUtc = Date.UTC(get("year"), get("month") - 1, get("day"), get("hour"), get("minute"), get("second"));
  return asUtc - Math.floor(instant.getTime() / 1000) * 1000;
}

/** Data i godzina w strefie (domyslnie polskiej) zamienione na chwile w czasie. */
export function zonedToInstant(ymd: string, hm: string, timeZone = TIME_ZONE): Date {
  const [h, min] = hm.split(":").map(Number);
  const guess = toUtcMs(ymd) + (h * 60 + min) * 60_000;
  const first = guess - zoneOffsetMs(new Date(guess), timeZone);
  const second = guess - zoneOffsetMs(new Date(first), timeZone);
  return new Date(second);
}

/** Chwila w czasie jako data i godzina w strefie (domyslnie polskiej). */
export function instantToZoned(instant: Date, timeZone = TIME_ZONE): { ymd: string; hm: string } {
  const local = new Date(instant.getTime() + zoneOffsetMs(instant, timeZone));
  const iso = local.toISOString();
  return { ymd: iso.slice(0, 10), hm: iso.slice(11, 16) };
}

export function todayLocal(now: Date = new Date()): string {
  return instantToZoned(now).ymd;
}

/**
 * Dzien wystapienia zadania: lokalna data terminu. Daty bez godzin sa zapisane
 * o polnocy UTC, wiec bierze sie je wprost.
 */
export function occurrenceDay(task: { dueDate: Date; hasTime: boolean }): string {
  return task.hasTime ? instantToZoned(task.dueDate).ymd : task.dueDate.toISOString().slice(0, 10);
}

/**
 * Termin wystapienia w danym dniu, z godzina i dlugoscia wzoru. Godzina jest lokalna,
 * wiec 10:00 zostaje 10:00 po obu stronach zmiany czasu.
 */
export function timingForDay(
  source: { startAt: Date | null; dueDate: Date; hasTime: boolean },
  ymd: string,
): { startAt: Date | null; dueDate: Date } {
  const lead = source.startAt ? source.dueDate.getTime() - source.startAt.getTime() : null;
  const dueDate = source.hasTime
    ? zonedToInstant(ymd, instantToZoned(source.dueDate).hm)
    : new Date(`${ymd}T00:00:00.000Z`);
  return { dueDate, startAt: lead === null ? null : new Date(dueDate.getTime() - lead) };
}

// ── regula ──────────────────────────────────────────────────────────────────

/**
 * Kolejne dni serii, zaczynajac od pierwszego wystapienia (`anchor`), ktore zawsze
 * jest pierwsze — nawet gdy nie wypada w zaznaczony dzien tygodnia. Konczy sie na
 * `until` albo po `count` wystapieniach; bez nich ogranicza ja tylko wolajacy.
 */
export function* occurrenceDays(rule: RecurrenceRule, anchor: string): Generator<string> {
  let yielded = 0;
  const emit = (ymd: string) => {
    if (rule.until && ymd > rule.until) return false;
    if (rule.count !== null && yielded >= rule.count) return false;
    yielded += 1;
    return true;
  };

  if (!emit(anchor)) return;
  yield anchor;

  const interval = Math.max(1, Math.min(MAX_INTERVAL, Math.floor(rule.interval)));
  // Twardy limit iteracji — regula bez konca nie moze zawiesic petli wolajacego.
  const SAFETY = 20_000;

  if (rule.frequency === "DAILY") {
    for (let k = 1; k < SAFETY; k++) {
      const day = addDays(anchor, k * interval);
      if (!emit(day)) return;
      yield day;
    }
    return;
  }

  if (rule.frequency === "WEEKLY") {
    const weekdays = [...new Set(rule.weekdays?.length ? rule.weekdays : [isoWeekday(anchor)])]
      .filter((d) => d >= 1 && d <= 7)
      .sort((a, b) => a - b);
    const monday = addDays(anchor, 1 - isoWeekday(anchor));
    for (let week = 0; week < SAFETY; week += interval) {
      for (const wd of weekdays) {
        const day = addDays(monday, week * 7 + wd - 1);
        if (day <= anchor) continue;
        if (!emit(day)) return;
        yield day;
      }
    }
    return;
  }

  // MONTHLY — ten sam dzien miesiaca; 31. w krotszym miesiacu to jego ostatni dzien.
  const [y, m, d] = anchor.split("-").map(Number);
  for (let k = 1; k < SAFETY; k++) {
    const monthIndex = m - 1 + k * interval;
    const year = y + Math.floor(monthIndex / 12);
    const month0 = monthIndex % 12;
    const day = Math.min(d, daysInMonth(year, month0));
    const ymd = `${year}-${String(month0 + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
    if (!emit(ymd)) return;
    yield ymd;
  }
}

// ── opis dla ludzi ──────────────────────────────────────────────────────────

const WEEKDAY_SHORT = ["", "pn", "wt", "śr", "czw", "pt", "sob", "nd"];

function plural(n: number, one: string, few: string, many: string): string {
  if (n === 1) return one;
  const last = n % 10;
  const lastTwo = n % 100;
  return last >= 2 && last <= 4 && (lastTwo < 12 || lastTwo > 14) ? few : many;
}

function formatYmd(ymd: string): string {
  const [y, m, d] = ymd.split("-");
  return `${d}.${m}.${y}`;
}

/** "co tydzień w pn, śr · do 30.06.2027" — opis do list i formularzy. */
export function describeRecurrence(rule: RecurrenceRule, anchor?: string): string {
  const n = rule.interval;
  let text: string;
  if (rule.frequency === "DAILY") {
    text = n === 1 ? "codziennie" : `co ${n} ${plural(n, "dzień", "dni", "dni")}`;
  } else if (rule.frequency === "WEEKLY") {
    const days = [...(rule.weekdays?.length ? rule.weekdays : anchor ? [isoWeekday(anchor)] : [])].sort(
      (a, b) => a - b,
    );
    const workdays = days.join(",") === "1,2,3,4,5";
    if (n === 1 && workdays) text = "w dni robocze";
    else {
      const every = n === 1 ? "co tydzień" : `co ${n} ${plural(n, "tydzień", "tygodnie", "tygodni")}`;
      text = days.length ? `${every} w ${days.map((d) => WEEKDAY_SHORT[d]).join(", ")}` : every;
    }
  } else {
    const every = n === 1 ? "co miesiąc" : `co ${n} ${plural(n, "miesiąc", "miesiące", "miesięcy")}`;
    text = anchor ? `${every}, ${Number(anchor.slice(8, 10))}. dnia` : every;
  }
  if (rule.until) text += ` · do ${formatYmd(rule.until)}`;
  else if (rule.count) text += ` · ${rule.count} ${plural(rule.count, "raz", "razy", "razy")}`;
  return text;
}

/** Regula z wiersza bazy (dni tygodnia zapisane jako "1,3"). */
export function ruleFromRow(row: {
  frequency: string;
  interval: number;
  weekdays: string | null;
  until: Date | null;
  count: number | null;
}): RecurrenceRule {
  return {
    frequency: row.frequency as RecurrenceFrequency,
    interval: row.interval,
    weekdays: row.weekdays ? row.weekdays.split(",").map(Number) : null,
    until: row.until ? row.until.toISOString().slice(0, 10) : null,
    count: row.count,
  };
}
