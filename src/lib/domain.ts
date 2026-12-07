/**
 * Slowniki domenowe ELEVATE OS — jedno zrodlo prawdy dla wartosci trzymanych
 * w bazie jako String (SQLite nie ma enumow) oraz dla etykiet w interfejsie.
 */

// ── Role (spec 06) ───────────────────────────────────────────────────────────
export const ROLES = ["ADMIN", "PARTNER", "CONSULTANT"] as const;
export type Role = (typeof ROLES)[number];

export const ROLE_LABEL: Record<Role, string> = {
  ADMIN: "Administrator",
  PARTNER: "Partner / Zarząd",
  CONSULTANT: "Konsultant",
};

/** Rola w zespole projektowym — kto czym zajmuje sie w tym konkretnym projekcie. */
export const PROJECT_MEMBER_ROLES = ["LIDER", "KONSULTANT", "WSPARCIE", "OBSERWATOR"] as const;
export type ProjectMemberRole = (typeof PROJECT_MEMBER_ROLES)[number];

export const PROJECT_MEMBER_ROLE_LABEL: Record<ProjectMemberRole, string> = {
  LIDER: "Lider",
  KONSULTANT: "Konsultant",
  WSPARCIE: "Wsparcie",
  OBSERWATOR: "Obserwator",
};

// ── Fazy metody Elevate (spec 07) ────────────────────────────────────────────
export const PHASES = ["EXPLORE", "ENGINEER", "EXECUTE", "ELEVATE"] as const;
export type Phase = (typeof PHASES)[number];

export const PHASE_LABEL: Record<Phase, string> = {
  EXPLORE: "Explore",
  ENGINEER: "Engineer",
  EXECUTE: "Execute",
  ELEVATE: "Elevate",
};

export const PHASE_DESC: Record<Phase, string> = {
  EXPLORE: "Diagnoza i audyt",
  ENGINEER: "Projektowanie strategii",
  EXECUTE: "Wdrożenie zmian",
  ELEVATE: "Skalowanie i monitoring",
};

// ── Status RAG (spec 03) ─────────────────────────────────────────────────────
export const RAG_STATUSES = ["GREEN", "AMBER", "RED"] as const;
export type RagStatus = (typeof RAG_STATUSES)[number];

// ── Status projektu ──────────────────────────────────────────────────────────
export const PROJECT_STATUSES = ["PLANNED", "ACTIVE", "ON_HOLD", "CLOSED"] as const;
export type ProjectStatus = (typeof PROJECT_STATUSES)[number];

export const PROJECT_STATUS_LABEL: Record<ProjectStatus, string> = {
  PLANNED: "Planowany",
  ACTIVE: "W realizacji",
  ON_HOLD: "Wstrzymany",
  CLOSED: "Zamknięty",
};

// ── Typy uslugi (spec 03) — slownik konfiguracyjny, ponizej wartosci startowe ─
export const SERVICE_TYPES = [
  "AUDYT_ECOMMERCE",
  "STRATEGIA_SPRZEDAZY",
  "INTERIM_MANAGEMENT",
  "WDROZENIE_NARZEDZIA",
  "SZKOLENIE_ZESPOLU",
  "EKSPANSJA_CROSS_BORDER",
] as const;
export type ServiceType = (typeof SERVICE_TYPES)[number];

export const SERVICE_TYPE_LABEL: Record<ServiceType, string> = {
  AUDYT_ECOMMERCE: "Audyt e-commerce",
  STRATEGIA_SPRZEDAZY: "Strategia sprzedaży",
  INTERIM_MANAGEMENT: "Interim management",
  WDROZENIE_NARZEDZIA: "Wdrożenie narzędzia",
  SZKOLENIE_ZESPOLU: "Szkolenie zespołu",
  EKSPANSJA_CROSS_BORDER: "Ekspansja cross-border",
};

// ── Rozliczenie projektu ─────────────────────────────────────────────────────

/**
 * Model rozliczenia. Projekt doradczy bywa jednorazowy (audyt, strategia)
 * albo abonamentowy (stala opieka, interim) — a to dwie rozne rzeczy finansowo:
 * jednorazowy ma wartosc umowy, abonament ma kwote za okres i moze nie miec konca.
 */
export const BILLING_MODELS = ["JEDNORAZOWY", "ABONAMENT"] as const;
export type BillingModel = (typeof BILLING_MODELS)[number];

export const BILLING_MODEL_LABEL: Record<BillingModel, string> = {
  JEDNORAZOWY: "Jednorazowy",
  ABONAMENT: "Abonament",
};

export const BILLING_PERIODS = ["MIESIECZNY", "KWARTALNY", "POLROCZNY", "ROCZNY"] as const;
export type BillingPeriod = (typeof BILLING_PERIODS)[number];

export const BILLING_PERIOD_LABEL: Record<BillingPeriod, string> = {
  MIESIECZNY: "Miesięcznie",
  KWARTALNY: "Kwartalnie",
  POLROCZNY: "Półrocznie",
  ROCZNY: "Rocznie",
};

/** Ile miesiecy trwa jeden okres — podstawa przeliczen na wartosc miesieczna. */
export const BILLING_PERIOD_MONTHS: Record<BillingPeriod, number> = {
  MIESIECZNY: 1,
  KWARTALNY: 3,
  POLROCZNY: 6,
  ROCZNY: 12,
};

// ── Zadania ──────────────────────────────────────────────────────────────────
export const TASK_STATUSES = ["TODO", "IN_PROGRESS", "REVIEW", "BLOCKED", "DONE"] as const;
export type TaskStatus = (typeof TASK_STATUSES)[number];

export const TASK_STATUS_LABEL: Record<TaskStatus, string> = {
  TODO: "Do zrobienia",
  IN_PROGRESS: "W toku",
  REVIEW: "Do przeglądu",
  BLOCKED: "Zablokowane",
  DONE: "Zrobione",
};

/// Kolumny tablicy Kanban w kolejnosci przeplywu
export const KANBAN_COLUMNS: TaskStatus[] = ["TODO", "IN_PROGRESS", "REVIEW", "BLOCKED", "DONE"];

/// Rodzaj pozycji na liscie zadan. Spotkanie i call maja date (zwykle z godzinami od-do).
export const TASK_KINDS = ["TASK", "MEETING", "CALL"] as const;
export type TaskKind = (typeof TASK_KINDS)[number];

export const TASK_KIND_LABEL: Record<TaskKind, string> = {
  TASK: "Zadanie",
  MEETING: "Spotkanie",
  CALL: "Call",
};

export const PRIORITIES = ["LOW", "MEDIUM", "HIGH", "CRITICAL"] as const;
export type Priority = (typeof PRIORITIES)[number];

export const PRIORITY_LABEL: Record<Priority, string> = {
  LOW: "Niski",
  MEDIUM: "Średni",
  HIGH: "Wysoki",
  CRITICAL: "Krytyczny",
};

// ── CRM ──────────────────────────────────────────────────────────────────────
export const CLIENT_STATUSES = ["PROSPEKT", "AKTYWNY", "STALY", "NIEAKTYWNY", "UTRACONY"] as const;
export type ClientStatus = (typeof CLIENT_STATUSES)[number];

export const CLIENT_STATUS_LABEL: Record<ClientStatus, string> = {
  PROSPEKT: "Prospekt",
  AKTYWNY: "Aktywny",
  STALY: "Stały klient",
  NIEAKTYWNY: "Nieaktywny",
  UTRACONY: "Utracony",
};

/**
 * Stan formalnosci z klientem — umowa i NDA. W bazie null = jeszcze nikt nie
 * ustawil (klienci sprzed wprowadzenia pol). Zmienia opiekun klienta albo Administrator.
 */
export const AGREEMENT_STATUSES = ["TAK", "NIE", "W_TRAKCIE"] as const;
export type AgreementStatus = (typeof AGREEMENT_STATUSES)[number];

export const AGREEMENT_STATUS_LABEL: Record<AgreementStatus, string> = {
  TAK: "Tak",
  NIE: "Nie",
  W_TRAKCIE: "W trakcie",
};

export const CLIENT_SEGMENTS = ["STRATEGICZNY", "KLUCZOWY", "STANDARDOWY", "JEDNORAZOWY"] as const;
export type ClientSegment = (typeof CLIENT_SEGMENTS)[number];

export const CLIENT_SEGMENT_LABEL: Record<ClientSegment, string> = {
  STRATEGICZNY: "Strategiczny",
  KLUCZOWY: "Kluczowy",
  STANDARDOWY: "Standardowy",
  JEDNORAZOWY: "Jednorazowy",
};

/**
 * Pipeline sprzedazowy AdviseYou. Etapy odzwierciedlaja realny proces:
 * od rozmowy diagnostycznej, przez przygotowanie i wyslanie oferty, po decyzje klienta.
 *
 * Zakup i odmowa to **dwa osobne etapy koncowe**, nie jeden wspolny. Na tablicy
 * widac wtedy od razu, ile spraw sie domknelo, a ile przepadlo — przy jednej
 * kolumnie trzeba bylo czytac status kazdej karty osobno.
 */
export const OPPORTUNITY_STAGES = [
  "KONSULTACJE",
  "OFERTA_W_PRZYGOTOWANIU",
  "OFERTA_WYSLANA",
  "WERYFIKACJA_OFERTY",
  "ZAKUP",
  "ODMOWA",
] as const;
export type OpportunityStage = (typeof OPPORTUNITY_STAGES)[number];

export const OPPORTUNITY_STAGE_LABEL: Record<OpportunityStage, string> = {
  KONSULTACJE: "Konsultacje biznesowe",
  OFERTA_W_PRZYGOTOWANIU: "Oferta w przygotowaniu",
  OFERTA_WYSLANA: "Wysłana oferta",
  WERYFIKACJA_OFERTY: "Weryfikacja oferty",
  ZAKUP: "Zakup",
  ODMOWA: "Odmowa",
};

export const OPPORTUNITY_STAGE_HINT: Record<OpportunityStage, string> = {
  KONSULTACJE: "Rozmowa diagnostyczna, rozpoznanie potrzeby",
  OFERTA_W_PRZYGOTOWANIU: "Zakres i wycena po naszej stronie",
  OFERTA_WYSLANA: "Oferta u klienta, czekamy na reakcję",
  WERYFIKACJA_OFERTY: "Klient analizuje, negocjacje i pytania",
  ZAKUP: "Podpisane — do konwersji w projekt",
  ODMOWA: "Nie doszło do współpracy",
};

/**
 * Kolor naglowka kolumny. Lejek idzie gradacja marki od jasnego niebieskiego
 * do granatu (zmienne --stage-N w globals.css, odwrocone w ciemnym motywie),
 * a etapy koncowe wychodza z tej skali — zielony i czerwony — bo oznaczaja
 * rozstrzygniecie, nie kolejny krok procesu.
 */
export const OPPORTUNITY_STAGE_COLOR: Record<OpportunityStage, string> = {
  KONSULTACJE: "var(--stage-1)",
  OFERTA_W_PRZYGOTOWANIU: "var(--stage-2)",
  OFERTA_WYSLANA: "var(--stage-3)",
  WERYFIKACJA_OFERTY: "var(--stage-4)",
  ZAKUP: "var(--good)",
  ODMOWA: "var(--crit)",
};

/** Etapy koncowe — szansa dociera tam wylacznie przez zamkniecie z czynnikami. */
export const TERMINAL_STAGES: readonly OpportunityStage[] = ["ZAKUP", "ODMOWA"];

export function isTerminalStage(stage: string): boolean {
  return (TERMINAL_STAGES as readonly string[]).includes(stage);
}

// ── Czynniki decyzji (spec 05 — nauka z wygranych i przegranych) ─────────────

/**
 * Dlaczego klient kupil. Zbierane przy wygranej, zeby dalo sie odpowiedziec
 * na pytanie "co domyka nasze oferty" liczbami, a nie wrazeniem.
 */
export const WIN_FACTORS = [
  "REKOMENDACJA",
  "DOPASOWANIE_ZAKRESU",
  "CENA",
  "TERMIN_REALIZACJI",
  "DOSWIADCZENIE_BRANZOWE",
  "RELACJA_Z_KONSULTANTEM",
  "REFERENCJE",
  "KOMPLEKSOWOSC",
  "SZYBKOSC_REAKCJI",
] as const;
export type WinFactor = (typeof WIN_FACTORS)[number];

export const WIN_FACTOR_LABEL: Record<WinFactor, string> = {
  REKOMENDACJA: "Rekomendacja / polecenie",
  DOPASOWANIE_ZAKRESU: "Dopasowanie zakresu do potrzeby",
  CENA: "Cena",
  TERMIN_REALIZACJI: "Termin realizacji",
  DOSWIADCZENIE_BRANZOWE: "Doświadczenie w branży klienta",
  RELACJA_Z_KONSULTANTEM: "Relacja z konsultantem",
  REFERENCJE: "Referencje i case studies",
  KOMPLEKSOWOSC: "Kompleksowość oferty",
  SZYBKOSC_REAKCJI: "Szybkość reakcji",
};

/** Dlaczego klient nie kupil. */
export const LOSS_FACTORS = [
  "CENA_ZA_WYSOKA",
  "BRAK_BUDZETU",
  "WYBRANO_KONKURENCJE",
  "REALIZACJA_WEWNETRZNA",
  "ODLOZONE_W_CZASIE",
  "ZMIANA_PRIORYTETOW",
  "BRAK_DECYZYJNOSCI",
  "ZAKRES_NIEADEKWATNY",
  "BRAK_KONTAKTU",
] as const;
export type LossFactor = (typeof LOSS_FACTORS)[number];

export const LOSS_FACTOR_LABEL: Record<LossFactor, string> = {
  CENA_ZA_WYSOKA: "Cena za wysoka",
  BRAK_BUDZETU: "Brak budżetu",
  WYBRANO_KONKURENCJE: "Wybrano konkurencję",
  REALIZACJA_WEWNETRZNA: "Realizacja własnymi siłami",
  ODLOZONE_W_CZASIE: "Odłożone w czasie",
  ZMIANA_PRIORYTETOW: "Zmiana priorytetów u klienta",
  BRAK_DECYZYJNOSCI: "Brak decyzji / rozmówca bez mandatu",
  ZAKRES_NIEADEKWATNY: "Zakres nieadekwatny do potrzeby",
  BRAK_KONTAKTU: "Klient przestał odpowiadać",
};

// ── Kanaly pozyskania leadow ─────────────────────────────────────────────────

/**
 * Skad przyszedl lead. Firma doradcza zyje z polecen i z obecnych klientow,
 * wiec te dwa kanaly sa osobno — "polecenie" i "kolejny projekt u klienta"
 * maja zupelnie inna konwersje i inny koszt niz zimny kontakt.
 */
export const LEAD_SOURCES = [
  "POLECENIE",
  "KLIENT_POWRACAJACY",
  "LINKEDIN",
  "STRONA_WWW",
  "PODCAST",
  "PUBLIKACJE",
  "WYDARZENIE",
  "PARTNER",
  "OUTBOUND",
  "INNE",
] as const;
export type LeadSource = (typeof LEAD_SOURCES)[number];

export const LEAD_SOURCE_LABEL: Record<LeadSource, string> = {
  POLECENIE: "Polecenie / rekomendacja",
  KLIENT_POWRACAJACY: "Obecny klient — kolejny projekt",
  LINKEDIN: "LinkedIn",
  STRONA_WWW: "Strona www / formularz",
  PODCAST: "Podcast",
  PUBLIKACJE: "Publikacje / newsletter / media",
  WYDARZENIE: "Wydarzenie / webinar / konferencja",
  PARTNER: "Partner biznesowy",
  OUTBOUND: "Outbound — mailing, telefon",
  INNE: "Inne",
};

// ── Ryzyka ───────────────────────────────────────────────────────────────────
export const RISK_STATUSES = ["OPEN", "MITIGATED", "CLOSED"] as const;
export type RiskStatus = (typeof RISK_STATUSES)[number];

export const RISK_STATUS_LABEL: Record<RiskStatus, string> = {
  OPEN: "Otwarte",
  MITIGATED: "Zmitygowane",
  CLOSED: "Zamknięte",
};

// ── Panel Usprawnien ─────────────────────────────────────────────────────────
export const IMPROVEMENT_STATUSES = ["NOWY", "W_ANALIZIE", "WDROZONY", "ODRZUCONY"] as const;
export type ImprovementStatus = (typeof IMPROVEMENT_STATUSES)[number];

export const IMPROVEMENT_STATUS_LABEL: Record<ImprovementStatus, string> = {
  NOWY: "Nowy",
  W_ANALIZIE: "W analizie",
  WDROZONY: "Wdrożony",
  ODRZUCONY: "Odrzucony",
};

// ── Cele i KPI ───────────────────────────────────────────────────────────────

/** Sekcje pulpitu KPI — w tej kolejnosci. */
export const KPI_CATEGORIES = ["SPRZEDAZ", "KLIENCI", "FINANSE", "ZESPOL"] as const;
export type KpiCategory = (typeof KPI_CATEGORIES)[number];

export const KPI_CATEGORY_LABEL: Record<KpiCategory, string> = {
  SPRZEDAZ: "Sprzedaż",
  KLIENCI: "Klienci",
  FINANSE: "Finanse",
  ZESPOL: "Zespół i operacje",
};

/**
 * Okres wskaznika. Kalendarzowe (miesiac, kwartal, rok) sa biezace i jeszcze
 * trwaja — dla nich liczymy tempo. Kroczace (30/90/365 dni) sa zawsze pelne.
 */
export const KPI_PERIODS = ["MONTH", "QUARTER", "YEAR", "LAST_30", "LAST_90", "LAST_365", "ALL"] as const;
export type KpiPeriod = (typeof KPI_PERIODS)[number];

export const KPI_PERIOD_LABEL: Record<KpiPeriod, string> = {
  MONTH: "Bieżący miesiąc",
  QUARTER: "Bieżący kwartał",
  YEAR: "Bieżący rok",
  LAST_30: "Ostatnie 30 dni",
  LAST_90: "Ostatnie 90 dni",
  LAST_365: "Ostatnie 12 miesięcy",
  ALL: "Od początku",
};

export const KPI_DIRECTIONS = ["UP", "DOWN"] as const;
export type KpiDirection = (typeof KPI_DIRECTIONS)[number];

export const KPI_DIRECTION_LABEL: Record<KpiDirection, string> = {
  UP: "Im więcej, tym lepiej",
  DOWN: "Im mniej, tym lepiej",
};

export const KPI_UNITS = [
  "COUNT",
  "PERCENT",
  "MONEY",
  "DAYS",
  "MONTHS",
  "HOURS",
  "MONEY_PER_DAY",
  "SCORE",
] as const;
export type KpiUnit = (typeof KPI_UNITS)[number];

export const KPI_UNIT_LABEL: Record<KpiUnit, string> = {
  COUNT: "Liczba",
  PERCENT: "Procent",
  MONEY: "Kwota (PLN)",
  DAYS: "Dni",
  MONTHS: "Miesiące",
  HOURS: "Godziny",
  MONEY_PER_DAY: "PLN dziennie",
  SCORE: "Punkty (np. NPS)",
};

/** Jednostki do wyboru przy wskazniku recznym i rezultacie recznym. */
export const MANUAL_KPI_UNITS = ["COUNT", "PERCENT", "MONEY", "DAYS", "HOURS", "SCORE"] as const;

export const KPI_AGGREGATIONS = ["SUM", "AVG", "LAST"] as const;
export type KpiAggregation = (typeof KPI_AGGREGATIONS)[number];

export const KPI_AGGREGATION_LABEL: Record<KpiAggregation, string> = {
  SUM: "Suma wpisów z okresu",
  AVG: "Średnia wpisów z okresu",
  LAST: "Ostatni wpis w okresie",
};

export const OBJECTIVE_STATUSES = ["ACTIVE", "CLOSED"] as const;
export type ObjectiveStatus = (typeof OBJECTIVE_STATUSES)[number];

export const OBJECTIVE_STATUS_LABEL: Record<ObjectiveStatus, string> = {
  ACTIVE: "W toku",
  CLOSED: "Zamknięty",
};

export const KEY_RESULT_KINDS = ["MANUAL", "METRIC"] as const;
export type KeyResultKind = (typeof KEY_RESULT_KINDS)[number];

export const KEY_RESULT_KIND_LABEL: Record<KeyResultKind, string> = {
  MANUAL: "Ręczny — aktualizowany check-inem",
  METRIC: "Z danych systemu — liczony sam",
};

export const CHECKIN_CONFIDENCE = ["ON_TRACK", "AT_RISK", "OFF_TRACK"] as const;
export type CheckInConfidence = (typeof CHECKIN_CONFIDENCE)[number];

export const CHECKIN_CONFIDENCE_LABEL: Record<CheckInConfidence, string> = {
  ON_TRACK: "Na dobrej drodze",
  AT_RISK: "Zagrożony",
  OFF_TRACK: "Poza torem",
};

// ── Pomocnicze ───────────────────────────────────────────────────────────────
export function labelOf<T extends string>(map: Record<T, string>, value: string): string {
  return (map as Record<string, string>)[value] ?? value;
}
