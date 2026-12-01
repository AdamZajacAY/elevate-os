import {
  KPI_PERIOD_LABEL,
  type KpiCategory,
  type KpiDirection,
  type KpiPeriod,
  type KpiUnit,
} from "@/lib/domain";

/**
 * Cele i KPI — czesc wspolna dla serwera i przegladarki: katalog wskaznikow,
 * okresy, formatowanie i ocena wzgledem celu. Bez dostepu do bazy — wyliczenia
 * na danych sa w `src/server/services/kpi.ts`.
 */

/** Zakladki modulu (parametr `zakladka` w adresie). */
export const KPI_TABS = ["pulpit", "okr", "analiza", "ustawienia"] as const;
export type KpiTab = (typeof KPI_TABS)[number];

// ═══════════════════════════════════════════════════════════════════════════
//  KATALOG WSKAZNIKOW
// ═══════════════════════════════════════════════════════════════════════════

export const METRIC_KEYS = [
  // sprzedaz
  "LEADS_NEW",
  "DEALS_WON",
  "DEALS_LOST",
  "WIN_RATE",
  "LEAD_CONVERSION",
  "WON_VALUE",
  "AVG_DEAL_SIZE",
  "SALES_CYCLE_DAYS",
  "SALES_VELOCITY",
  "PIPELINE_VALUE",
  "PIPELINE_WEIGHTED",
  "OPEN_OPPORTUNITIES",
  "OVERDUE_OPPORTUNITIES",
  // klienci
  "NEW_CLIENTS",
  "CLIENT_LIFETIME_MONTHS",
  "CLIENT_LTV",
  "REPEAT_CLIENT_RATE",
  "CLIENTS_NO_CONTACT",
  "CLIENT_MEETINGS",
  // finanse
  "MARGIN_PCT_ACTIVE",
  "MARGIN_PCT_CLOSED",
  "MRR",
  // zespol
  "UTILIZATION",
  "HOURS_LOGGED",
  "TASKS_ON_TIME",
] as const;
export type MetricKey = (typeof METRIC_KEYS)[number];

/** Wskaznik reczny — wartosci wpisuje uzytkownik. */
export const MANUAL_METRIC = "MANUAL";

export type MetricDef = {
  label: string;
  /** Jak liczymy — pokazywane w formularzu i w dymku na karcie. */
  description: string;
  category: KpiCategory;
  unit: KpiUnit;
  /** false = stan na dzis; okres wskaznika nie ma znaczenia */
  periodic: boolean;
  /**
   * true = wartosc narasta w trakcie okresu (liczba, suma). Dla trwajacego
   * miesiaca czy kwartalu porownujemy wtedy TEMPO, a nie surowa wartosc —
   * inaczej w polowie miesiaca kazdy cel sprzedazowy swiecilby na czerwono.
   */
  additive: boolean;
  direction: KpiDirection;
  /** Czy dziala filtr szans: kanal, typ uslugi, opiekun */
  filterable: boolean;
};

export const METRICS: Record<MetricKey, MetricDef> = {
  LEADS_NEW: {
    label: "Nowe leady",
    description: "Szanse, które przyszły w okresie (data pozyskania leada, a bez niej — data wpisu).",
    category: "SPRZEDAZ",
    unit: "COUNT",
    periodic: true,
    additive: true,
    direction: "UP",
    filterable: true,
  },
  DEALS_WON: {
    label: "Wygrane szanse",
    description: "Szanse rozstrzygnięte jako zakup w okresie.",
    category: "SPRZEDAZ",
    unit: "COUNT",
    periodic: true,
    additive: true,
    direction: "UP",
    filterable: true,
  },
  DEALS_LOST: {
    label: "Przegrane szanse",
    description: "Szanse rozstrzygnięte jako odmowa w okresie.",
    category: "SPRZEDAZ",
    unit: "COUNT",
    periodic: true,
    additive: true,
    direction: "DOWN",
    filterable: true,
  },
  WIN_RATE: {
    label: "Skuteczność ofert (win rate)",
    description:
      "Wygrane ÷ (wygrane + przegrane) wśród szans rozstrzygniętych w okresie. Otwarte szanse nie wchodzą do mianownika.",
    category: "SPRZEDAZ",
    unit: "PERCENT",
    periodic: true,
    additive: false,
    direction: "UP",
    filterable: true,
  },
  LEAD_CONVERSION: {
    label: "Konwersja lead → klient",
    description:
      "Jaki odsetek leadów pozyskanych w okresie skończył się zakupem. Liczone kohortą, więc świeże okresy rosną z czasem, gdy oferty się rozstrzygają.",
    category: "SPRZEDAZ",
    unit: "PERCENT",
    periodic: true,
    additive: false,
    direction: "UP",
    filterable: true,
  },
  WON_VALUE: {
    label: "Wartość wygranych",
    description: "Suma wartości szans wygranych w okresie — sprzedaż zakontraktowana.",
    category: "SPRZEDAZ",
    unit: "MONEY",
    periodic: true,
    additive: true,
    direction: "UP",
    filterable: true,
  },
  AVG_DEAL_SIZE: {
    label: "Średnia wartość kontraktu",
    description: "Średnia wartość szans wygranych w okresie (bez szans bez wpisanej wartości).",
    category: "SPRZEDAZ",
    unit: "MONEY",
    periodic: true,
    additive: false,
    direction: "UP",
    filterable: true,
  },
  SALES_CYCLE_DAYS: {
    label: "Długość cyklu leada",
    description: "Średnia liczba dni od pozyskania leada do wygranej, dla szans wygranych w okresie.",
    category: "SPRZEDAZ",
    unit: "DAYS",
    periodic: true,
    additive: false,
    direction: "DOWN",
    filterable: true,
  },
  SALES_VELOCITY: {
    label: "Prędkość sprzedaży",
    description:
      "Otwarte szanse × skuteczność × średnia wartość kontraktu ÷ długość cyklu. Ile złotych dziennie „przepływa” przez lejek.",
    category: "SPRZEDAZ",
    unit: "MONEY_PER_DAY",
    periodic: true,
    additive: false,
    direction: "UP",
    filterable: true,
  },
  PIPELINE_VALUE: {
    label: "Pipeline — wartość nominalna",
    description: "Suma wartości otwartych szans, stan na dziś.",
    category: "SPRZEDAZ",
    unit: "MONEY",
    periodic: false,
    additive: false,
    direction: "UP",
    filterable: true,
  },
  PIPELINE_WEIGHTED: {
    label: "Pipeline ważony",
    description: "Wartość otwartych szans ważona prawdopodobieństwem, stan na dziś.",
    category: "SPRZEDAZ",
    unit: "MONEY",
    periodic: false,
    additive: false,
    direction: "UP",
    filterable: true,
  },
  OPEN_OPPORTUNITIES: {
    label: "Otwarte szanse",
    description: "Liczba szans w toku, stan na dziś.",
    category: "SPRZEDAZ",
    unit: "COUNT",
    periodic: false,
    additive: false,
    direction: "UP",
    filterable: true,
  },
  OVERDUE_OPPORTUNITIES: {
    label: "Szanse po terminie zamknięcia",
    description:
      "Otwarte szanse ze spodziewaną datą zamknięcia w przeszłości — higiena pipeline'u, stan na dziś.",
    category: "SPRZEDAZ",
    unit: "COUNT",
    periodic: false,
    additive: false,
    direction: "DOWN",
    filterable: true,
  },
  NEW_CLIENTS: {
    label: "Nowi klienci",
    description:
      "Klienci, z którymi współpraca ruszyła w okresie — pierwsza wygrana szansa albo pierwszy projekt.",
    category: "KLIENCI",
    unit: "COUNT",
    periodic: true,
    additive: true,
    direction: "UP",
    filterable: false,
  },
  CLIENT_LIFETIME_MONTHS: {
    label: "Długość życia klienta",
    description:
      "Średnia liczba miesięcy od startu pierwszego projektu do końca ostatniego (dla trwających — do dziś). Stan na dziś.",
    category: "KLIENCI",
    unit: "MONTHS",
    periodic: false,
    additive: false,
    direction: "UP",
    filterable: false,
  },
  CLIENT_LTV: {
    label: "Wartość klienta (LTV)",
    description:
      "Średni przychód na klienta ze wszystkich jego projektów (abonamenty — naliczone do dziś). Stan na dziś.",
    category: "KLIENCI",
    unit: "MONEY",
    periodic: false,
    additive: false,
    direction: "UP",
    filterable: false,
  },
  REPEAT_CLIENT_RATE: {
    label: "Klienci powracający",
    description: "Odsetek klientów z co najmniej dwoma projektami wśród klientów z jakimkolwiek projektem.",
    category: "KLIENCI",
    unit: "PERCENT",
    periodic: false,
    additive: false,
    direction: "UP",
    filterable: false,
  },
  CLIENTS_NO_CONTACT: {
    label: "Klienci bez kontaktu 30+ dni",
    description: "Aktywni i stali klienci bez odnotowanego kontaktu od ponad 30 dni, stan na dziś.",
    category: "KLIENCI",
    unit: "COUNT",
    periodic: false,
    additive: false,
    direction: "DOWN",
    filterable: false,
  },
  CLIENT_MEETINGS: {
    label: "Spotkania z klientami",
    description: "Notatki ze spotkań z datą spotkania w okresie.",
    category: "KLIENCI",
    unit: "COUNT",
    periodic: true,
    additive: true,
    direction: "UP",
    filterable: false,
  },
  MARGIN_PCT_ACTIVE: {
    label: "Marża portfela",
    description:
      "Marża projektów w realizacji: przychód minus koszt pracy i podwykonawców. Ta sama liczba co w module Finanse.",
    category: "FINANSE",
    unit: "PERCENT",
    periodic: false,
    additive: false,
    direction: "UP",
    filterable: false,
  },
  MARGIN_PCT_CLOSED: {
    label: "Marża projektów zamkniętych",
    description: "Marża projektów zamkniętych w okresie — rozliczony wynik, a nie prognoza.",
    category: "FINANSE",
    unit: "PERCENT",
    periodic: true,
    additive: false,
    direction: "UP",
    filterable: false,
  },
  MRR: {
    label: "Przychód powtarzalny (MRR)",
    description: "Miesięczna wartość aktywnych abonamentów, stan na dziś.",
    category: "FINANSE",
    unit: "MONEY",
    periodic: false,
    additive: false,
    direction: "UP",
    filterable: false,
  },
  UTILIZATION: {
    label: "Wykorzystanie zespołu",
    description: "Godziny zarejestrowane ÷ zdolność (FTE × 8 h × dni robocze) w okresie, do dziś.",
    category: "ZESPOL",
    unit: "PERCENT",
    periodic: true,
    additive: false,
    direction: "UP",
    filterable: false,
  },
  HOURS_LOGGED: {
    label: "Zarejestrowane godziny",
    description: "Suma godzin z wpisów czasu w okresie.",
    category: "ZESPOL",
    unit: "HOURS",
    periodic: true,
    additive: true,
    direction: "UP",
    filterable: false,
  },
  TASKS_ON_TIME: {
    label: "Terminowość zadań",
    description:
      "Odsetek zadań zamkniętych w okresie, które zmieściły się w terminie — projektowych i sprzedażowych (CRM). Spotkania i calle się nie liczą.",
    category: "ZESPOL",
    unit: "PERCENT",
    periodic: true,
    additive: false,
    direction: "UP",
    filterable: false,
  },
};

export function isMetricKey(value: string | null | undefined): value is MetricKey {
  return !!value && (METRIC_KEYS as readonly string[]).includes(value);
}

/** Etykieta wskaznika z katalogu albo opis wskaznika recznego. */
export function metricLabel(metric: string): string {
  if (isMetricKey(metric)) return METRICS[metric].label;
  return "Wskaźnik ręczny";
}

// ═══════════════════════════════════════════════════════════════════════════
//  OKRESY
// ═══════════════════════════════════════════════════════════════════════════

export type Range = {
  start: Date;
  /** Granica wylaczna — `[start, end)` */
  end: Date;
  label: string;
  short: string;
  /** Okres kalendarzowy, ktory jeszcze trwa */
  inProgress: boolean;
  /** Jaka czesc okresu minela (0–1); dla okresow kroczacych zawsze 1 */
  elapsed: number;
};

const MONTH_SHORT = ["sty", "lut", "mar", "kwi", "maj", "cze", "lip", "sie", "wrz", "paź", "lis", "gru"];
const MONTH_FULL = [
  "styczeń",
  "luty",
  "marzec",
  "kwiecień",
  "maj",
  "czerwiec",
  "lipiec",
  "sierpień",
  "wrzesień",
  "październik",
  "listopad",
  "grudzień",
];

const ROLLING_DAYS: Partial<Record<KpiPeriod, number>> = { LAST_30: 30, LAST_90: 90, LAST_365: 365 };

/** Najblizsza polnoc po `now` — gorna granica okien konczacych sie dzisiaj. */
function nextMidnight(now: Date): Date {
  const d = new Date(now);
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() + 1);
  return d;
}

function dayMonth(d: Date): string {
  return `${d.getDate()} ${MONTH_SHORT[d.getMonth()]}`;
}

function clamp01(x: number): number {
  return Math.min(1, Math.max(0, x));
}

function calendarRange(start: Date, end: Date, label: string, short: string, now: Date): Range {
  const elapsed = clamp01((now.getTime() - start.getTime()) / (end.getTime() - start.getTime()));
  return { start, end, label, short, inProgress: now >= start && now < end, elapsed };
}

/**
 * Okres wskaznika przesuniety o `offset` (0 = biezacy, -1 = poprzedni...).
 * Daty liczone w strefie serwera, tak jak reszta aplikacji.
 */
export function resolveRange(period: KpiPeriod, offset = 0, now = new Date()): Range {
  switch (period) {
    case "MONTH": {
      const start = new Date(now.getFullYear(), now.getMonth() + offset, 1);
      const end = new Date(start.getFullYear(), start.getMonth() + 1, 1);
      return calendarRange(
        start,
        end,
        `${MONTH_FULL[start.getMonth()]} ${start.getFullYear()}`,
        `${MONTH_SHORT[start.getMonth()]} ${String(start.getFullYear()).slice(2)}`,
        now,
      );
    }
    case "QUARTER": {
      const q = Math.floor(now.getMonth() / 3);
      const start = new Date(now.getFullYear(), (q + offset) * 3, 1);
      const end = new Date(start.getFullYear(), start.getMonth() + 3, 1);
      const label = `Q${Math.floor(start.getMonth() / 3) + 1} ${start.getFullYear()}`;
      return calendarRange(start, end, label, label, now);
    }
    case "YEAR": {
      const start = new Date(now.getFullYear() + offset, 0, 1);
      const end = new Date(start.getFullYear() + 1, 0, 1);
      return calendarRange(start, end, String(start.getFullYear()), String(start.getFullYear()), now);
    }
    case "ALL": {
      return {
        start: new Date(2000, 0, 1),
        end: nextMidnight(now),
        label: "od początku",
        short: "całość",
        inProgress: false,
        elapsed: 1,
      };
    }
    default: {
      const days = ROLLING_DAYS[period] ?? 30;
      const end = nextMidnight(now);
      end.setDate(end.getDate() + offset * days);
      return rollingWindow(days, end, offset === 0 ? KPI_PERIOD_LABEL[period].toLowerCase() : null, now);
    }
  }
}

function rollingWindow(days: number, end: Date, label: string | null, now: Date): Range {
  const start = new Date(end);
  start.setDate(start.getDate() - days);
  const lastDay = new Date(end);
  lastDay.setDate(lastDay.getDate() - 1);
  const year = lastDay.getFullYear() !== now.getFullYear() ? ` ${lastDay.getFullYear()}` : "";
  return {
    start,
    end,
    label: label ?? `${days} dni do ${dayMonth(lastDay)}${year}`,
    short: `${dayMonth(lastDay)}${year}`,
    inProgress: false,
    elapsed: 1,
  };
}

/**
 * Punkt historii trendu. Okresy kalendarzowe ida okres po okresie; kroczace
 * przesuwaja sie co 30 dni (dla 90 i 365 dni okna na siebie zachodza — to
 * zwykly trend "ostatnich 12 miesiecy"). Krok rowny dlugosci okna dawalby przy
 * 365 dniach szesc lat wstecz i piec pustych punktow na szesc.
 */
export function historyRange(period: KpiPeriod, index: number, now = new Date()): Range {
  const days = ROLLING_DAYS[period];
  if (!days) return resolveRange(period, index, now);
  if (index === 0) return resolveRange(period, 0, now);
  const end = nextMidnight(now);
  end.setDate(end.getDate() + index * Math.min(days, 30));
  return rollingWindow(days, end, null, now);
}

/**
 * Ten sam odcinek poprzedniego okresu — "do tego samego dnia".
 * Trwajacy listopad porownujemy z pierwszymi 29 dniami pazdziernika,
 * a nie z calym pazdziernikiem, bo to drugie zawsze wypada na niekorzysc.
 */
export function truncateRange(range: Range, elapsed: number): Range {
  const end = new Date(range.start.getTime() + elapsed * (range.end.getTime() - range.start.getTime()));
  return { ...range, end, inProgress: false, elapsed: 1 };
}

/** Okres celu OKR — od pierwszego do ostatniego dnia wlacznie. */
export function objectiveRange(periodStart: Date, periodEnd: Date, now = new Date()): Range {
  const start = new Date(periodStart);
  start.setHours(0, 0, 0, 0);
  const end = new Date(periodEnd);
  end.setHours(0, 0, 0, 0);
  end.setDate(end.getDate() + 1);
  const span = Math.max(end.getTime() - start.getTime(), 1);
  return {
    start,
    end,
    label: `${dayMonth(start)} ${start.getFullYear()} – ${dayMonth(new Date(end.getTime() - 86_400_000))} ${new Date(end.getTime() - 86_400_000).getFullYear()}`,
    short: "",
    inProgress: now >= start && now < end,
    elapsed: clamp01((now.getTime() - start.getTime()) / span),
  };
}

/** Szybkie wybory okresu celu w formularzu. */
export function quarterBounds(offset = 0, now = new Date()): { start: Date; end: Date; label: string } {
  const r = resolveRange("QUARTER", offset, now);
  const last = new Date(r.end);
  last.setDate(last.getDate() - 1);
  return { start: r.start, end: last, label: r.label };
}

export function yearBounds(offset = 0, now = new Date()): { start: Date; end: Date; label: string } {
  const r = resolveRange("YEAR", offset, now);
  const last = new Date(r.end);
  last.setDate(last.getDate() - 1);
  return { start: r.start, end: last, label: r.label };
}

// ═══════════════════════════════════════════════════════════════════════════
//  FORMATOWANIE
// ═══════════════════════════════════════════════════════════════════════════

const nf0 = new Intl.NumberFormat("pl-PL", { maximumFractionDigits: 0 });
const nf1 = new Intl.NumberFormat("pl-PL", { maximumFractionDigits: 1 });
const money = new Intl.NumberFormat("pl-PL", { style: "currency", currency: "PLN", maximumFractionDigits: 0 });

export function formatMetric(value: number | null | undefined, unit: KpiUnit | string): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return "—";
  switch (unit) {
    case "PERCENT":
      return `${nf1.format(value)}%`;
    case "MONEY":
      return money.format(value);
    case "MONEY_PER_DAY":
      return `${money.format(value)}/dzień`;
    case "DAYS": {
      const rounded = Math.round(value);
      return `${nf0.format(rounded)} ${rounded === 1 ? "dzień" : "dni"}`;
    }
    case "MONTHS":
      return `${nf1.format(value)} mies.`;
    case "HOURS":
      return `${nf1.format(value)} h`;
    case "SCORE":
      return nf1.format(value);
    default:
      return Number.isInteger(value) ? nf0.format(value) : nf1.format(value);
  }
}

/** Roznica w jednostce wskaznika — dla procentow w punktach procentowych. */
export function formatDelta(delta: number, unit: KpiUnit | string): string {
  const sign = delta > 0 ? "+" : delta < 0 ? "−" : "±";
  const abs = Math.abs(delta);
  if (unit === "PERCENT") return `${sign}${nf1.format(abs)} pp`;
  return `${sign}${formatMetric(abs, unit)}`;
}

// ═══════════════════════════════════════════════════════════════════════════
//  OCENA WZGLEDEM CELU
// ═══════════════════════════════════════════════════════════════════════════

export type KpiStatus = "good" | "warn" | "crit" | "none";

export const KPI_STATUS_LABEL: Record<KpiStatus, string> = {
  good: "Na celu",
  warn: "Blisko celu",
  crit: "Poza celem",
  none: "Bez celu",
};

/**
 * Status wzgledem celu.
 *  - UP: cel osiagniety przy wartosci >= cel; ostrzezenie powyzej progu (np. 80% celu).
 *  - DOWN: cel to limit; ostrzezenie do (200 - prog)% limitu — przy progu 80
 *    cykl dluzszy o 20% od limitu jest jeszcze zolty, dluzszy — czerwony.
 */
export function evaluateStatus(
  value: number | null,
  target: number | null,
  direction: KpiDirection | string,
  warnThreshold: number,
): KpiStatus {
  if (value === null || target === null) return "none";
  const warn = warnThreshold / 100;
  if (direction === "DOWN") {
    if (value <= target) return "good";
    if (target === 0) return "crit";
    return value <= target * (2 - warn) ? "warn" : "crit";
  }
  if (value >= target) return "good";
  if (target <= 0) return "crit";
  return value >= target * warn ? "warn" : "crit";
}

/** Czy zmiana jest poprawa — zalezy od kierunku wskaznika. */
export function deltaTone(delta: number, direction: KpiDirection | string): "good" | "crit" | "neutral" {
  if (Math.abs(delta) < 1e-9) return "neutral";
  const better = direction === "DOWN" ? delta < 0 : delta > 0;
  return better ? "good" : "crit";
}

// ═══════════════════════════════════════════════════════════════════════════
//  OKR
// ═══════════════════════════════════════════════════════════════════════════

/**
 * Postep rezultatu: droga od wartosci startowej do docelowej. Dziala tez dla
 * celow malejacych (cykl z 60 do 40 dni): (50 - 60) / (40 - 60) = 50%.
 * Bez przycinania — 120% to informacja, nie blad.
 */
export function keyResultProgress(start: number, target: number, current: number | null): number | null {
  if (current === null) return null;
  if (target === start) return current === target ? 1 : 0;
  return (current - start) / (target - start);
}

/** Postep celu — srednia wazona rezultatow, kazdy przyciety do 0–100%. */
export function objectiveProgress(items: { progress: number | null; weight: number }[]): number | null {
  const totalWeight = items.reduce((sum, i) => sum + i.weight, 0);
  if (items.length === 0 || totalWeight === 0) return null;
  const sum = items.reduce((acc, i) => acc + clamp01(i.progress ?? 0) * i.weight, 0);
  return sum / totalWeight;
}

export type OkrTone = "good" | "warn" | "crit" | "neutral";

/**
 * Status celu wzgledem uplywu czasu. Cel w polowie kwartalu z 50% postepu jest
 * na dobrej drodze; ten sam postep tydzien przed koncem — juz nie.
 */
export function okrStatus(
  progress: number | null,
  range: Range,
  closed: boolean,
  now = new Date(),
): { tone: OkrTone; label: string } {
  const p = progress ?? 0;
  if (closed || now >= range.end) {
    if (p >= 1) return { tone: "good", label: "Osiągnięty" };
    if (p >= 0.7) return { tone: "warn", label: "Częściowo osiągnięty" };
    return { tone: "crit", label: "Nieosiągnięty" };
  }
  if (now < range.start) return { tone: "neutral", label: "Jeszcze nie ruszył" };
  if (p >= 1) return { tone: "good", label: "Osiągnięty przed czasem" };
  const gap = range.elapsed - p;
  if (gap <= 0.1) return { tone: "good", label: "Zgodnie z planem" };
  if (gap <= 0.25) return { tone: "warn", label: "Lekkie opóźnienie" };
  return { tone: "crit", label: "Zagrożony" };
}

// ═══════════════════════════════════════════════════════════════════════════
//  ZESTAW STARTOWY
// ═══════════════════════════════════════════════════════════════════════════

/**
 * Wskazniki proponowane na start. Bez celow — cel to decyzja zarzadu,
 * nie wartosc, ktora system moze zgadnac.
 */
export const STARTER_KPIS: { metric: MetricKey; period: KpiPeriod }[] = [
  { metric: "LEADS_NEW", period: "MONTH" },
  { metric: "WIN_RATE", period: "QUARTER" },
  { metric: "LEAD_CONVERSION", period: "QUARTER" },
  { metric: "WON_VALUE", period: "QUARTER" },
  { metric: "AVG_DEAL_SIZE", period: "LAST_365" },
  { metric: "SALES_CYCLE_DAYS", period: "LAST_365" },
  { metric: "PIPELINE_WEIGHTED", period: "MONTH" },
  { metric: "NEW_CLIENTS", period: "QUARTER" },
  { metric: "CLIENT_LIFETIME_MONTHS", period: "MONTH" },
  { metric: "CLIENT_LTV", period: "MONTH" },
  { metric: "REPEAT_CLIENT_RATE", period: "MONTH" },
  { metric: "MARGIN_PCT_ACTIVE", period: "MONTH" },
  { metric: "MRR", period: "MONTH" },
  { metric: "UTILIZATION", period: "LAST_30" },
];

// ═══════════════════════════════════════════════════════════════════════════
//  SUGESTIE
// ═══════════════════════════════════════════════════════════════════════════

export type KpiSuggestion = {
  name: string;
  why: string;
  metric: MetricKey | typeof MANUAL_METRIC;
  period: KpiPeriod;
  filterSource?: string;
  // tylko reczne
  category?: KpiCategory;
  unit?: KpiUnit;
  aggregation?: "SUM" | "AVG" | "LAST";
  direction?: KpiDirection;
  description?: string;
};

/**
 * Wskazniki warte dolozenia ponad zestaw startowy. Czesc liczy sie z danych
 * (czesto z filtrem kanalu), czesc wymaga wpisow — to rzeczy, ktorych system
 * nie wie sam (NPS, koszt marketingu).
 */
export const KPI_SUGGESTIONS: KpiSuggestion[] = [
  {
    name: "Leady z poleceń",
    why: "Polecenia to zwykle najtańszy i najlepiej domykający się kanał firmy doradczej — warto widzieć, czy rośnie.",
    metric: "LEADS_NEW",
    period: "QUARTER",
    filterSource: "POLECENIE",
  },
  {
    name: "Sprzedaż do obecnych klientów",
    why: "Kolejne projekty u tych samych klientów. Razem z LTV pokazuje, czy klienci zostają na dłużej.",
    metric: "WON_VALUE",
    period: "QUARTER",
    filterSource: "KLIENT_POWRACAJACY",
  },
  {
    name: "Prędkość sprzedaży",
    why: "Łączy cztery dźwignie lejka — liczbę szans, skuteczność, wartość i cykl — w jedną liczbę.",
    metric: "SALES_VELOCITY",
    period: "LAST_90",
  },
  {
    name: "Szanse po terminie zamknięcia",
    why: "Higiena pipeline'u: przeterminowane szanse zawyżają prognozę i zwykle są już stracone.",
    metric: "OVERDUE_OPPORTUNITIES",
    period: "MONTH",
  },
  {
    name: "Klienci bez kontaktu 30+ dni",
    why: "Wczesny sygnał ryzyka odejścia — cisza poprzedza utratę klienta.",
    metric: "CLIENTS_NO_CONTACT",
    period: "MONTH",
  },
  {
    name: "Spotkania z klientami",
    why: "Aktywność, która poprzedza leady i kolejne projekty — wskaźnik wyprzedzający.",
    metric: "CLIENT_MEETINGS",
    period: "MONTH",
  },
  {
    name: "Marża projektów zamkniętych",
    why: "Rozliczony wynik zamiast prognozy — pokazuje, czy wyceny trzymają się realizacji.",
    metric: "MARGIN_PCT_CLOSED",
    period: "QUARTER",
  },
  {
    name: "Terminowość zadań",
    why: "Jakość dowożenia, która przekłada się na rekomendacje.",
    metric: "TASKS_ON_TIME",
    period: "QUARTER",
  },
  {
    name: "NPS klientów",
    why: "Skłonność do polecenia z ankiety po projekcie — paliwo dla kanału poleceń.",
    metric: MANUAL_METRIC,
    period: "QUARTER",
    category: "KLIENCI",
    unit: "SCORE",
    aggregation: "AVG",
    direction: "UP",
    description: "Net Promoter Score z ankiety po zakończeniu projektu, skala −100…100.",
  },
  {
    name: "Koszt marketingu i sprzedaży",
    why: "Wydatki na pozyskanie. Zestawione z liczbą nowych klientów dają koszt pozyskania klienta (CAC).",
    metric: MANUAL_METRIC,
    period: "QUARTER",
    category: "FINANSE",
    unit: "MONEY",
    aggregation: "SUM",
    direction: "DOWN",
    description: "Reklama, wydarzenia, narzędzia sprzedażowe, prowizje partnerów.",
  },
  {
    name: "Publikacje i odcinki podcastu",
    why: "Treści budujące kanał inbound — sprawdzisz, czy przekładają się na leady z podcastu i publikacji.",
    metric: MANUAL_METRIC,
    period: "MONTH",
    category: "SPRZEDAZ",
    unit: "COUNT",
    aggregation: "SUM",
    direction: "UP",
  },
];
