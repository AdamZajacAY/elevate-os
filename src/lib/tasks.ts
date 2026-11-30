import { daysUntil } from "@/lib/format";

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
