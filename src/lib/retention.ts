/**
 * Okresy przechowywania danych (RODO art. 5 ust. 1 lit. e) — jedno zrodlo dla
 * sprzatania retencyjnego, kopii zapasowych i polityki prywatnosci, ktora je cytuje.
 * Modul bez zaleznosci serwerowych, wiec moze go czytac kazda strona.
 */

/** Ile lat po zamknieciu ostatniego projektu wolno trzymac dane klienta (terminy podatkowe). */
export const CLIENT_RETENTION_YEARS = 5;

/**
 * Potencjalny klient bez zadnego projektu: po tylu latach bez ruchu (klient, szanse,
 * zadania, notatki) trafia do przegladu. Bez tego leady lezaly w bazie bez konca.
 */
export const PROSPECT_REVIEW_YEARS = 2;

/** Po ilu dniach kasujemy techniczne slady, ktore nie sluza juz zadnemu celowi. */
export const RETENTION_DAYS = {
  /** Proby logowania — potrzebne wylacznie na czas okna blokady i analizy incydentu. */
  loginAttempts: 30,
  /** Przeczytane powiadomienia — po miesiacu nie niosa juz informacji. */
  readNotifications: 30,
  /** Dziennik audytu — dwa lata, zeby dalo sie odtworzyc historie zmian. */
  auditLog: 730,
  /** Linki z maila (logowanie, haslo) — liczone od wygasniecia; po miesiacu to juz tylko slad. */
  authTokens: 30,
} as const;

/** Ile kopii dziennych trzymamy — tyle tez najdluzej zyja w kopiach dane zanonimizowanych osob. */
export const DAILY_BACKUP_KEEP = 14;
