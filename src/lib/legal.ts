/**
 * Dane administratora danych osobowych — w jednym miejscu dla polityki prywatnosci,
 * klauzuli na ekranie logowania i panelu "Twoje dane i prywatnosc".
 *
 * Zrodlo: www.adviseyou.pl (stan: listopad 2026). Przed publikacja sprawdz z odpisem
 * KRS pelna nazwe i siedzibe, a jesli chcesz je pokazac — uzupelnij KRS i NIP.
 * Plik trafia do przegladarki: nic tu nie moze byc sekretem.
 */
export const LEGAL = {
  controllerName: "Advise You Sp. z o.o.",
  controllerAddress: "ul. Dąbrowskiego 75/38, 60-523 Poznań",
  /** Numery rejestrowe — opcjonalne; puste nie sa wyswietlane. */
  krs: null as string | null,
  nip: null as string | null,
  /** Adres do spraw danych osobowych (zadania z art. 15–22 RODO, pytania, naruszenia). */
  privacyEmail: "consulting@adviseyou.pl",
  website: "https://www.adviseyou.pl",
  /**
   * Inspektor ochrony danych — null, bo nie zostal wyznaczony. Obowiazek z art. 37 RODO
   * nie dotyczy firmy tej skali i profilu; jesli IOD zostanie powolany, wpisz jego kontakt.
   */
  dpoEmail: null as string | null,
  /** Wersja i data polityki — zmien przy kazdej zmianie tresci. */
  policyVersion: "1.0",
  policyDate: "7 grudnia 2026",
} as const;
