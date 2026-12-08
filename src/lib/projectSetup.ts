/**
 * Projekt "do uzupełnienia" — zalozony automatycznie przy zamknieciu szansy na Zakup.
 *
 * Pipeline i karta klienta niosa nazwe, klienta, typ uslugi, opiekuna, wycene
 * i notatki. Nie niosa terminow realizacji (oczekiwana data zamkniecia szansy
 * to data decyzji klienta, nie koniec projektu), budzetu ani skladu zespolu —
 * te luki wylicza ponizsza funkcja, zeby lista i karta projektu pokazywaly
 * dokladnie to, czego brakuje, zamiast ogolnego "uzupełnij dane".
 */
export type SetupGapInput = {
  startDate: Date | string | null;
  endDate: Date | string | null;
  description: string | null;
  billingModel: string;
  budget: number | null;
  contractValue: number | null;
  /** Aktywni czlonkowie zespolu (bez tych, ktorzy odeszli). */
  memberCount: number;
};

/**
 * Brakujace pozycje, w kolejnosci, w jakiej opiekun zwykle je uzupelnia.
 * Pola finansowe tylko dla rol, ktore je widza — konsultant dostalby inaczej
 * informacje o polu, ktorego wartosci serwer mu nie zwraca.
 */
export function projectSetupGaps(p: SetupGapInput, showMoney: boolean): string[] {
  const gaps: string[] = [];
  if (!p.startDate) gaps.push("termin startu");
  if (!p.endDate) gaps.push("planowany koniec");
  if (p.memberCount === 0) gaps.push("zespół projektu");
  if (!p.description?.trim()) gaps.push("zakres / opis");
  if (showMoney) {
    if (p.budget === null) gaps.push("budżet");
    // Abonament bezterminowy nie ma wartosci umowy z definicji — nie jest luka.
    if (p.billingModel === "JEDNORAZOWY" && p.contractValue === null) gaps.push("wartość umowy");
  }
  return gaps;
}
