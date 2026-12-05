import { dayKey, daysUntil, formatDate, formatDateRange, formatDateTime, formatTime } from "@/lib/format";
import { TASK_KIND_LABEL, labelOf, type TaskKind } from "@/lib/domain";

/**
 * Reguly zadan dzielone przez serwer i przegladarke — okno tworzenia zadania
 * podpowiada tego samego wykonawce, ktorego potem zaakceptuje API.
 */

/**
 * Wartosc filtra "kontekst" na tablicy zadan oznaczajaca zadania sprzedazowe (CRM).
 * W `src/lib`, nie w komponencie: strona serwerowa i widok kliencki dziela ja,
 * a stala z pliku "use client" jest po stronie serwera tylko referencja.
 */
export const CRM_FILTER = "crm";

/**
 * Po terminie = termin minal (liczony w dniach, nie godzinach) i zadanie nie jest zamkniete.
 * Termin "dzis" jeszcze nie jest po terminie.
 */
export function isOverdue(dueDate: Date | string | null | undefined, status: string): boolean {
  if (status === "DONE") return false;
  const days = daysUntil(dueDate);
  return days !== null && days < 0;
}

/** Ile dni po terminie (liczba dodatnia) — do etykiety obok czerwonego wyroznienia. */
export function daysOverdue(dueDate: Date | string | null | undefined): number {
  const days = daysUntil(dueDate);
  return days !== null && days < 0 ? -days : 0;
}

export type CrmOwners = {
  /** Opiekun szansy — pierwszy w kolejce, bo prowadzi konkretna sprzedaz. */
  opportunityOwnerId?: string | null;
  /** Opiekun klienta — gdy zadanie dotyczy klienta ogolnie albo szansa nie ma opiekuna. */
  clientOwnerId?: string | null;
};

/**
 * Domyslny wykonawca zadania sprzedazowego: opiekun szansy, potem opiekun klienta,
 * a gdy zadnego nie ma (albo konto jest nieaktywne) — osoba zakladajaca zadanie.
 */
export function defaultCrmAssignee(
  owners: CrmOwners,
  creatorId: string,
  isActive: (userId: string) => boolean,
): string {
  for (const id of [owners.opportunityOwnerId, owners.clientOwnerId]) {
    if (id && isActive(id)) return id;
  }
  return creatorId;
}

/**
 * Kogo moze wskazac osoba bez uprawnien administratora: siebie albo opiekuna
 * (szansy lub klienta). Kazdego innego wskazuje Administrator.
 */
export function selfServiceCrmAssignees(
  owners: CrmOwners,
  creatorId: string,
  isActive: (userId: string) => boolean,
): string[] {
  const ids = [creatorId, owners.opportunityOwnerId, owners.clientOwnerId].filter(
    (id): id is string => !!id && (id === creatorId || isActive(id)),
  );
  return [...new Set(ids)];
}

// ── Spotkania, calle i zakres od-do ─────────────────────────────────────────

/** Spotkanie i call to pozycje "w kalendarzu" — zawsze z data, zwykle z godzinami. */
export function isScheduledKind(kind: string): boolean {
  return kind === "MEETING" || kind === "CALL";
}

/** Domyslna dlugosc w minutach — podpowiadana w oknie, gdy ktos wpisze sam poczatek. */
export const DEFAULT_DURATION_MIN: Record<TaskKind, number> = { TASK: 60, MEETING: 60, CALL: 30 };

export function taskKindLabel(kind: string): string {
  return labelOf(TASK_KIND_LABEL, kind);
}

/** "zadanie" / "spotkanie" / "call" — do zdan typu "Nowe spotkanie". */
export function taskKindNoun(kind: string): string {
  return taskKindLabel(kind).toLowerCase();
}

export type TaskTiming = {
  kind: string;
  startAt: Date | null;
  dueDate: Date | null;
};

/**
 * Spojnosc terminu — ta sama regula w API (422) i w oknach (komunikat przed wyslaniem).
 * Zwraca opis bledu albo null.
 */
export function timingError(t: TaskTiming): string | null {
  if (isScheduledKind(t.kind) && !t.dueDate) {
    return t.kind === "CALL" ? "Call musi mieć datę" : "Spotkanie musi mieć datę";
  }
  if (t.startAt && t.dueDate && t.startAt.getTime() > t.dueDate.getTime()) {
    return "Początek musi być przed końcem (od ≤ do)";
  }
  return null;
}

type DateLike = Date | string | null | undefined;

/**
 * Kiedy — jednym napisem, do list i kart:
 *   zadanie z terminem:   "5 gru 2026"           (z godzina: "5 gru 2026, 14:00")
 *   zadanie od-do:        "1–5 gru 2026"
 *   spotkanie / call:     "1 gru 2026, 10:00–11:00"
 *   tylko poczatek:       "od 1 gru 2026"
 */
export function formatWhen(startAt: DateLike, dueDate: DateLike, hasTime: boolean): string {
  if (startAt && dueDate) return formatDateRange(startAt, dueDate, hasTime);
  if (dueDate) return hasTime ? formatDateTime(dueDate) : formatDate(dueDate);
  if (startAt) return `od ${hasTime ? formatDateTime(startAt) : formatDate(startAt)}`;
  return "bez terminu";
}

/**
 * To samo co `formatWhen`, ale na dwie linie (dzien / godziny) — do waskich kolumn
 * i telefonu, gdzie "2 gru 2026, 10:00–11:30" w jednej linii zabiera miejsce tytulowi.
 */
export function whenParts(
  startAt: DateLike,
  dueDate: DateLike,
  hasTime: boolean,
): { main: string; sub: string | null } {
  if (hasTime && dueDate) {
    const end = new Date(dueDate);
    if (startAt) {
      const start = new Date(startAt);
      if (dayKey(start) === dayKey(end)) {
        return {
          main: formatDate(end),
          sub:
            start.getTime() === end.getTime()
              ? formatTime(end)
              : `${formatTime(start)}–${formatTime(end)}`,
        };
      }
      return { main: `${formatDateTime(start)} –`, sub: formatDateTime(end) };
    }
    return { main: formatDate(end), sub: `do ${formatTime(end)}` };
  }
  if (hasTime && startAt) return { main: `od ${formatDate(startAt)}`, sub: formatTime(startAt) };
  return { main: formatWhen(startAt, dueDate, hasTime), sub: null };
}

/**
 * Dalsze wystapienia serii do zwiniecia na listach. Z kazdej serii widac zalegle
 * wystapienia i najblizsze nadchodzace — kolejne, powstale z wyprzedzeniem,
 * zasmiecalyby liste piecioma identycznymi callami. Zwraca id ukrytych i, dla
 * pokazanego wystapienia, ile dalszych schowano.
 */
export function laterOccurrences<
  T extends { id: string; seriesId: string | null; status: string; dueDate: string | null },
>(tasks: T[], today: string = dayKey(new Date())): { hidden: Set<string>; laterCount: Map<string, number> } {
  const upcoming = tasks
    .filter((t) => t.seriesId && t.status !== "DONE" && t.dueDate && dayKey(t.dueDate) >= today)
    .sort((a, b) => a.dueDate!.localeCompare(b.dueDate!));
  const shownBySeries = new Map<string, string>();
  const hidden = new Set<string>();
  const laterCount = new Map<string, number>();
  for (const t of upcoming) {
    const shown = shownBySeries.get(t.seriesId!);
    if (!shown) {
      shownBySeries.set(t.seriesId!, t.id);
      continue;
    }
    hidden.add(t.id);
    laterCount.set(shown, (laterCount.get(shown) ?? 0) + 1);
  }
  return { hidden, laterCount };
}
