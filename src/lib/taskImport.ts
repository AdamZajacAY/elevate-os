import {
  PRIORITY_LABEL,
  TASK_KIND_LABEL,
  TASK_STATUS_LABEL,
  type Priority,
  type TaskKind,
  type TaskStatus,
} from "@/lib/domain";

/**
 * Import zadan z arkusza (CSV, XLSX). Definicja kolumn jest jedna — z niej powstaje
 * szablon, z niej serwer rozpoznaje naglowki w pliku i z niej okno pokazuje opis.
 */

export const IMPORT_MAX_ROWS = 500;
export const IMPORT_MAX_BYTES = 2 * 1024 * 1024;
/** Rozszerzenia w oknie wyboru pliku. O formacie i tak decyduje zawartosc, nie nazwa. */
export const IMPORT_ACCEPT = ".csv,.txt,.xlsx,.xls";

export type ImportField =
  | "title"
  | "project"
  | "stage"
  | "kind"
  | "status"
  | "priority"
  | "assignee"
  | "collaborators"
  | "start"
  | "due"
  | "hours"
  | "location"
  | "description";

export type ImportColumn = {
  field: ImportField;
  /** Naglowek w szablonie. */
  header: string;
  /** Inne naglowki, ktore tez rozpoznajemy (po normalizacji: male litery, bez ogonkow). */
  aliases: string[];
  required: boolean;
  hint: string;
  example: string;
  /** Szerokosc kolumny w szablonie XLSX (w znakach). */
  width: number;
};

export const IMPORT_COLUMNS: ImportColumn[] = [
  {
    field: "title",
    header: "Tytuł",
    aliases: ["tytul", "nazwa", "nazwa zadania", "zadanie", "temat", "title"],
    required: true,
    hint: "Od 3 do 200 znaków.",
    example: "Raport z diagnozy",
    width: 42,
  },
  {
    field: "project",
    header: "Projekt",
    aliases: ["projekt", "kod projektu", "nr projektu", "project"],
    required: false,
    hint:
      "Kod projektu (np. PRJ-0001) albo jego pełna nazwa. Puste — projekt wybrany w oknie importu.",
    example: "PRJ-0001",
    width: 14,
  },
  {
    field: "stage",
    header: "Etap",
    aliases: ["etap", "etap projektu", "faza", "harmonogram", "stage"],
    required: false,
    hint: "Nazwa etapu z harmonogramu tego projektu. Puste — zadanie bez etapu.",
    example: "Diagnoza i zbiór danych",
    width: 30,
  },
  {
    field: "kind",
    header: "Rodzaj",
    aliases: ["rodzaj", "typ", "kind"],
    required: false,
    hint: "Zadanie, Spotkanie albo Call. Puste — Zadanie.",
    example: "Zadanie",
    width: 12,
  },
  {
    field: "status",
    header: "Status",
    aliases: ["status", "stan"],
    required: false,
    hint: "Do zrobienia, W toku, Do przeglądu, Zablokowane albo Zrobione. Puste — Do zrobienia.",
    example: "Do zrobienia",
    width: 15,
  },
  {
    field: "priority",
    header: "Priorytet",
    aliases: ["priorytet", "waznosc", "priority"],
    required: false,
    hint: "Niski, Średni, Wysoki albo Krytyczny. Puste — Średni.",
    example: "Wysoki",
    width: 12,
  },
  {
    field: "assignee",
    header: "Wykonawca",
    aliases: ["wykonawca", "osoba", "odpowiedzialny", "odpowiedzialna", "przypisane do", "assignee"],
    required: false,
    hint: "E-mail albo imię i nazwisko aktywnego użytkownika. Puste — nieprzypisane.",
    example: "jan.kowalski@example.com",
    width: 28,
  },
  {
    field: "collaborators",
    header: "Współpracownicy",
    aliases: ["wspolpracownicy", "wspolpraca", "uczestnicy"],
    required: false,
    hint: "E-maile albo imiona i nazwiska, rozdzielone przecinkiem lub średnikiem.",
    example: "",
    width: 28,
  },
  {
    field: "start",
    header: "Start",
    aliases: ["start", "od", "poczatek", "data rozpoczecia", "data startu", "rozpoczecie"],
    required: false,
    hint: "Data RRRR-MM-DD albo DD.MM.RRRR, opcjonalnie z godziną GG:MM.",
    example: "2027-01-11",
    width: 17,
  },
  {
    field: "due",
    header: "Termin",
    aliases: ["termin", "do", "koniec", "deadline", "data zakonczenia", "termin wykonania"],
    required: false,
    hint:
      "Data jak w Start. Spotkanie i call muszą mieć termin albo start z godziną (wtedy koniec = start + 60 min, call 30 min).",
    example: "2027-01-22",
    width: 17,
  },
  {
    field: "hours",
    header: "Godziny szacowane",
    aliases: ["godziny szacowane", "szacowane godziny", "godziny", "estymacja", "szacunek", "h"],
    required: false,
    hint: "Liczba godzin, np. 8 albo 2,5.",
    example: "16",
    width: 11,
  },
  {
    field: "location",
    header: "Miejsce / link",
    aliases: ["miejsce link", "miejsce", "link", "lokalizacja"],
    required: false,
    hint: "Dla spotkania i callu: adres, sala albo link do rozmowy.",
    example: "",
    width: 24,
  },
  {
    field: "description",
    header: "Opis",
    aliases: ["opis", "szczegoly", "uwagi", "description"],
    required: false,
    hint: "Dowolny tekst, do 5000 znaków.",
    example: "Wnioski z wywiadów i rekomendacje",
    width: 48,
  },
];

/** Naglowek do porownan: male litery, bez ogonkow, bez znakow innych niz litery i cyfry. */
export function normalizeHeader(value: string): string {
  return foldText(value).replace(/[^a-z0-9]+/g, " ").trim();
}

/** Male litery bez polskich znakow. NFD nie rozklada "ł", wiec ta litera osobno. */
export function foldText(value: string): string {
  return value
    .toLowerCase()
    .replace(/ł/g, "l")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "");
}

function labelLookup<K extends string>(labels: Record<K, string>, extra: Record<string, K>) {
  const map = new Map<string, K>();
  for (const [code, label] of Object.entries(labels) as [K, string][]) {
    map.set(normalizeHeader(label), code);
    map.set(normalizeHeader(code), code);
  }
  for (const [alias, code] of Object.entries(extra)) map.set(normalizeHeader(alias), code);
  return map;
}

export const STATUS_BY_LABEL = labelLookup<TaskStatus>(TASK_STATUS_LABEL, {
  nowe: "TODO",
  "do zrobienia": "TODO",
  otwarte: "TODO",
  "w trakcie": "IN_PROGRESS",
  "w realizacji": "IN_PROGRESS",
  przeglad: "REVIEW",
  "do akceptacji": "REVIEW",
  wstrzymane: "BLOCKED",
  gotowe: "DONE",
  zakonczone: "DONE",
  wykonane: "DONE",
});

export const PRIORITY_BY_LABEL = labelLookup<Priority>(PRIORITY_LABEL, {
  niska: "LOW",
  srednia: "MEDIUM",
  normalny: "MEDIUM",
  wysoka: "HIGH",
  pilne: "CRITICAL",
  krytyczna: "CRITICAL",
});

export const KIND_BY_LABEL = labelLookup<TaskKind>(TASK_KIND_LABEL, {
  rozmowa: "CALL",
  telefon: "CALL",
  spotkania: "MEETING",
  zadania: "TASK",
});

/** Wiersz podgladu importu — to, co okno pokazuje przed zapisem. */
export type ImportPreviewRow = {
  /** Numer wiersza w arkuszu (jak w Excelu), zeby blad dalo sie znalezc. */
  line: number;
  title: string;
  projectCode: string | null;
  stageName: string | null;
  kind: string;
  status: string;
  priority: string;
  assigneeName: string | null;
  collaboratorNames: string[];
  /** "5 gru 2026" / "1–5 gru 2026" / "11 sty 2027, 10:00–11:00" — albo null bez terminu. */
  when: string | null;
  estimatedHours: number | null;
  errors: string[];
  warnings: string[];
};

export type ImportPreview = {
  fileName: string;
  /** Arkusz, z ktorego czytano (XLSX) — przy CSV null. */
  sheetName: string | null;
  rows: ImportPreviewRow[];
  total: number;
  valid: number;
  /** Naglowki, ktorych nie rozpoznalismy — ich kolumny sa pomijane. */
  ignoredColumns: string[];
};

/** "1 zadanie", "3 zadania", "5 zadań", "22 zadania". */
export function tasksWord(n: number): string {
  if (n === 1) return "zadanie";
  const last = n % 10;
  const lastTwo = n % 100;
  return last >= 2 && last <= 4 && (lastTwo < 12 || lastTwo > 14) ? "zadania" : "zadań";
}
