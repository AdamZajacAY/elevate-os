/**
 * Dane administratora danych osobowych — w jednym miejscu dla polityki prywatnosci,
 * klauzuli na ekranie logowania i panelu "Twoje dane i prywatnosc".
 *
 * Zrodlo: odpis aktualny KRS 0001167883 (API KRS Ministerstwa Sprawiedliwosci, stan z dnia
 * 03.12.2026, pobrany 23.12.2026) i dane od zarzadu. Sad rejestrowy ustalony wedlug siedziby
 * spolki — odpis z API go nie podaje, bo ostatni wpis dokonal system teleinformatyczny.
 * Przy zmianie danych w KRS zaktualizuj ten plik i podnies wersje polityki.
 * Plik trafia do przegladarki: nic tu nie moze byc sekretem.
 */
export const LEGAL = {
  controllerName: "Advise You sp. z o.o.",
  /** Pelna firma spolki, tak jak w KRS (art. 206 KSH). */
  controllerFullName: "Advise You spółka z ograniczoną odpowiedzialnością",
  /** Siedziba w miejscowniku, do zdania „z siedzibą …”. */
  controllerSeat: "w Poznaniu",
  controllerAddress: "ul. Jana Henryka Dąbrowskiego 75/38, 60-523 Poznań",
  krs: "0001167883",
  registryCourt:
    "Sąd Rejonowy Poznań – Nowe Miasto i Wilda w Poznaniu, VIII Wydział Gospodarczy Krajowego Rejestru Sądowego",
  nip: "7812087928",
  regon: "541495770",
  shareCapital: "5 000,00 zł",
  /** Adres do spraw danych osobowych (zadania z art. 15–22 RODO, pytania, naruszenia). */
  privacyEmail: "consulting@adviseyou.pl",
  website: "https://www.adviseyou.pl",
  /**
   * Inspektor ochrony danych — null, bo nie zostal wyznaczony. Obowiazek z art. 37 RODO
   * nie dotyczy firmy tej skali i profilu; jesli IOD zostanie powolany, wpisz jego kontakt.
   */
  dpoEmail: null as string | null,
  /** Wersja i data polityki — zmien przy kazdej zmianie tresci. */
  policyVersion: "1.1",
  policyDate: "23 grudnia 2026",
} as const;

/** Krotka identyfikacja spolki: nazwa, adres, KRS i NIP — do klauzul i stopek. */
export const LEGAL_SHORT = `${LEGAL.controllerName}, ${LEGAL.controllerAddress}, KRS ${LEGAL.krs}, NIP ${LEGAL.nip}`;
