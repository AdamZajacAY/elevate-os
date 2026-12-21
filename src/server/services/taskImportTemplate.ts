import { PHASES, PHASE_LABEL } from "@/lib/domain";
import {
  CHECKLIST_COLUMNS,
  CHECKLIST_SHEET,
  IMPORT_COLUMNS,
  IMPORT_MAX_ROWS,
  TASKS_SHEET,
  type ImportColumn,
} from "@/lib/taskImport";
import type { CurrentUser } from "@/server/session";
import {
  KIND_LABELS,
  PRIORITY_LABELS,
  STATUS_LABELS,
  activePeople,
  importableProjects,
} from "@/server/services/taskImport";
import { XLSX_STYLE, buildXlsx, columnLetter, type Validation, type WriteCell } from "@/server/spreadsheet/xlsx";

/**
 * Szablon importu. XLSX ma cztery arkusze: "Zadania" i "Checklista" (do wypelnienia,
 * z listami rozwijanymi), "Instrukcja" i "Słowniki" (projekty, etapy i osoby, ktore
 * import zna). CSV to sam wiersz naglowkow jednej czesci — zadan albo checklisty.
 */

const DICT = "Słowniki";

function columnOf(field: (typeof IMPORT_COLUMNS)[number]["field"]): string {
  return columnLetter(IMPORT_COLUMNS.findIndex((c) => c.field === field));
}

export type TemplatePart = "tasks" | "checklist";

export function templateCsv(part: TemplatePart = "tasks"): Buffer {
  const columns: ImportColumn<string>[] = part === "checklist" ? CHECKLIST_COLUMNS : IMPORT_COLUMNS;
  const header = columns.map((c) => c.header).join(";");
  // BOM — bez niego Excel otwiera UTF-8 jako Windows-1250 i psuje polskie znaki.
  return Buffer.from(`﻿${header}\r\n`, "utf8");
}

export async function templateXlsx(user: CurrentUser, projectId: string | null): Promise<Buffer> {
  const [allProjects, people] = await Promise.all([importableProjects(user), activePeople()]);
  const open = allProjects.filter((p) => p.status !== "CLOSED");
  const primary = projectId ? (open.find((p) => p.id === projectId) ?? null) : null;
  const projects = primary ? [primary, ...open.filter((p) => p !== primary)] : open;

  // Lista etapow do wyboru: z projektu, z ktorego pobrano szablon, a bez niego — ze wszystkich.
  const stageNames = [
    ...new Set((primary ? [primary] : projects).flatMap((p) => p.stages.map((s) => s.name))),
  ];

  const last = IMPORT_MAX_ROWS + 1;
  const range = (field: Parameters<typeof columnOf>[0]) =>
    `${columnOf(field)}2:${columnOf(field)}${last}`;
  const dictRange = (col: string, count: number) => `'${DICT}'!$${col}$2:$${col}$${count + 1}`;

  const validations: Validation[] = [
    {
      sqref: range("kind"),
      type: "list",
      formula1: `"${KIND_LABELS.join(",")}"`,
      errorStyle: "stop",
      error: "Wybierz rodzaj z listy.",
    },
    {
      sqref: range("status"),
      type: "list",
      formula1: `"${STATUS_LABELS.join(",")}"`,
      errorStyle: "stop",
      error: "Wybierz status z listy.",
    },
    {
      sqref: range("priority"),
      type: "list",
      formula1: `"${PRIORITY_LABELS.join(",")}"`,
      errorStyle: "stop",
      error: "Wybierz priorytet z listy.",
    },
    {
      sqref: range("hours"),
      type: "decimal",
      formula1: "0",
      formula2: "1000",
      errorStyle: "stop",
      error: "Wpisz liczbę godzin od 0 do 1000.",
    },
  ];
  if (projects.length) {
    validations.push({
      sqref: range("project"),
      type: "list",
      formula1: dictRange("A", projects.length),
      errorStyle: "information",
      prompt: "Kod projektu. Puste — projekt wybrany w oknie importu.",
    });
  }
  if (stageNames.length) {
    validations.push({
      sqref: range("stage"),
      type: "list",
      formula1: dictRange("E", stageNames.length),
      errorStyle: "information",
      prompt: "Etap z harmonogramu projektu (pełna lista w arkuszu Słowniki).",
    });
  }
  if (people.length) {
    validations.push({
      sqref: range("assignee"),
      type: "list",
      formula1: dictRange("G", people.length),
      errorStyle: "information",
      prompt: "Imię i nazwisko albo e-mail.",
    });
  }

  const checklistColumn = (field: (typeof CHECKLIST_COLUMNS)[number]["field"]) =>
    columnLetter(CHECKLIST_COLUMNS.findIndex((c) => c.field === field));
  const checklistRange = (field: Parameters<typeof checklistColumn>[0]) =>
    `${checklistColumn(field)}2:${checklistColumn(field)}${last}`;
  const checklistValidations: Validation[] = [
    {
      sqref: checklistRange("phase"),
      type: "list",
      formula1: `"${PHASES.map((p) => PHASE_LABEL[p]).join(",")}"`,
      errorStyle: "stop",
      error: "Wybierz fazę z listy albo zostaw pole puste.",
      prompt: "Puste — bieżąca faza projektu.",
    },
  ];
  if (projects.length) {
    checklistValidations.push({
      sqref: checklistRange("project"),
      type: "list",
      formula1: dictRange("A", projects.length),
      errorStyle: "information",
      prompt: "Kod projektu. Puste — projekt wybrany w oknie importu.",
    });
  }

  // Przyklady w instrukcji z prawdziwych danych — kod, etap i osoba, ktore import przyjmie.
  const sample = primary ?? projects[0];
  const examples: Partial<Record<(typeof IMPORT_COLUMNS)[number]["field"], string>> = {
    project: sample?.code,
    stage: (primary ?? projects.find((p) => p.stages.length))?.stages[0]?.name,
    assignee: people[0]?.email,
  };

  const instructions: WriteCell[][] = [
    [{ value: "Import zadań i checklisty — instrukcja", style: XLSX_STYLE.title }],
    [],
    [`1. Wpisz zadania w arkuszu „${TASKS_SHEET}”, a pozycje checklisty w arkuszu „${CHECKLIST_SHEET}”: jeden wiersz to jedno zadanie albo jedna pozycja. Nie zmieniaj nagłówków w pierwszym wierszu. Jeden z arkuszy może zostać pusty.`],
    ["2. W ELEVATE otwórz Zadania → Importuj (albo Importuj na karcie projektu), wybierz plik i sprawdź podgląd."],
    ["3. Import zapisuje wszystkie wiersze naraz albo żaden. Błędy poprawiasz w pliku i wczytujesz go ponownie."],
    [
      primary
        ? `4. Szablon pobrany z projektu ${primary.code} · ${primary.name} — wiersze bez kodu projektu trafią do projektu wybranego w oknie importu.`
        : "4. Wiersze bez kodu projektu trafią do projektu wybranego w oknie importu.",
    ],
    ["5. Etap musi już istnieć w harmonogramie projektu — nowe etapy dodajesz na karcie projektu, w sekcji „Harmonogram projektu”."],
    ["6. Daty: RRRR-MM-DD albo DD.MM.RRRR, z godziną np. 2027-01-11 10:00 (czas polski). Plik CSV może mieć separator ; albo , — import rozpozna go sam."],
    [`7. Jednorazowo do ${IMPORT_MAX_ROWS} zadań i ${IMPORT_MAX_ROWS} pozycji checklisty. Arkusz „${DICT}” pokazuje projekty, etapy i osoby, które import rozpozna.`],
    ["8. Pozycje checklisty dodaje opiekun projektu albo Administrator. Nowe pozycje trafiają na koniec checklisty projektu, w kolejności z pliku."],
    [],
    [{ value: `Arkusz „${TASKS_SHEET}”`, style: XLSX_STYLE.bold }],
    ["Kolumna", "Wymagana", "Co wpisać", "Przykład"].map((value) => ({ value, style: XLSX_STYLE.header })),
    ...IMPORT_COLUMNS.map((c) => [
      { value: c.header, style: XLSX_STYLE.bold },
      { value: c.required ? "tak" : "nie", style: XLSX_STYLE.wrap },
      { value: c.hint, style: XLSX_STYLE.wrap },
      { value: examples[c.field] ?? c.example, style: XLSX_STYLE.muted },
    ]),
    [],
    [{ value: `Arkusz „${CHECKLIST_SHEET}”`, style: XLSX_STYLE.bold }],
    ["Kolumna", "Wymagana", "Co wpisać", "Przykład"].map((value) => ({ value, style: XLSX_STYLE.header })),
    ...CHECKLIST_COLUMNS.map((c) => [
      { value: c.header, style: XLSX_STYLE.bold },
      { value: c.required ? "tak" : "nie", style: XLSX_STYLE.wrap },
      { value: c.hint, style: XLSX_STYLE.wrap },
      { value: c.field === "project" ? (examples.project ?? c.example) : c.example, style: XLSX_STYLE.muted },
    ]),
  ];

  const dictRows: WriteCell[][] = [
    ["Kod projektu", "Nazwa projektu", "Etapy w projekcie", "", "Etap (lista)", "", "Osoba", "E-mail"].map(
      (value) => (value ? { value, style: XLSX_STYLE.header } : null),
    ),
  ];
  const height = Math.max(projects.length, stageNames.length, people.length);
  for (let i = 0; i < height; i++) {
    const p = projects[i];
    dictRows.push([
      p?.code ?? null,
      p?.name ?? null,
      p ? { value: p.stages.map((s) => s.name).join(" · ") || "—", style: XLSX_STYLE.wrap } : null,
      null,
      stageNames[i] ?? null,
      null,
      people[i]?.fullName ?? null,
      people[i]?.email ?? null,
    ]);
  }

  return buildXlsx([
    {
      name: TASKS_SHEET,
      rows: [IMPORT_COLUMNS.map((c) => ({ value: c.header, style: XLSX_STYLE.header }))],
      widths: IMPORT_COLUMNS.map((c) => c.width),
      freezeHeader: true,
      validations,
    },
    {
      name: CHECKLIST_SHEET,
      rows: [CHECKLIST_COLUMNS.map((c) => ({ value: c.header, style: XLSX_STYLE.header }))],
      widths: CHECKLIST_COLUMNS.map((c) => c.width),
      freezeHeader: true,
      validations: checklistValidations,
    },
    { name: "Instrukcja", rows: instructions, widths: [22, 11, 70, 30] },
    { name: DICT, rows: dictRows, widths: [14, 34, 48, 3, 30, 3, 26, 30], freezeHeader: true },
  ]);
}
