import { prisma } from "@/lib/prisma";
import { projectScopeWhere } from "@/lib/rbac";
import { formatDateRange } from "@/lib/format";
import { zonedToInstant } from "@/lib/recurrence";
import { DEFAULT_DURATION_MIN, formatWhen, isScheduledKind, taskKindNoun } from "@/lib/tasks";
import {
  PRIORITY_LABEL,
  TASK_KIND_LABEL,
  TASK_STATUS_LABEL,
  type Priority,
  type TaskKind,
  type TaskStatus,
} from "@/lib/domain";
import {
  IMPORT_COLUMNS,
  IMPORT_MAX_ROWS,
  KIND_BY_LABEL,
  PRIORITY_BY_LABEL,
  STATUS_BY_LABEL,
  foldText,
  normalizeHeader,
  tasksWord,
  type ImportField,
  type ImportPreview,
  type ImportPreviewRow,
} from "@/lib/taskImport";
import type { CurrentUser } from "@/server/session";
import { taskCreateSchema } from "@/server/validators/schemas";
import { resolveTiming } from "@/server/services/tasks";
import { nextCodes } from "@/server/services/counter";
import { refreshRag } from "@/server/services/rag";
import { notify } from "@/server/services/notifications";
import { audit } from "@/server/services/audit";
import { queueGooglePush } from "@/server/services/googleCalendar";
import { excelSerialToParts, readXlsx, type Cell } from "@/server/spreadsheet/xlsx";
import { decodeText, looksBinary, parseCsv } from "@/server/spreadsheet/csv";
import { isZip, ZipError } from "@/server/spreadsheet/zip";

/**
 * Import zadan projektowych z pliku. Dwa kroki z tym samym plikiem: podglad
 * (walidacja kazdego wiersza, nic nie zapisuje) i zapis — wszystkie wiersze naraz
 * albo zaden, zeby poprawiony plik dalo sie wczytac ponownie bez dubli.
 *
 * Reguly sa te same co przy `POST /api/tasks`: projekt w zasiegu uzytkownika,
 * aktywni wykonawcy, spojny termin, ten sam schemat Zod na koniec.
 */

const LEGACY_XLS =
  "To plik w starym formacie Excel 97–2003 (.xls). Otwórz go w Excelu, zapisz jako „Skoroszyt programu Excel (.xlsx)” albo CSV i wczytaj ponownie.";

type Sheet = { sheetName: string | null; rows: Cell[][]; date1904: boolean };

/** Rozpoznaje format po zawartosci (nie po rozszerzeniu) i zwraca komorki arkusza. */
export function readSheet(buf: Buffer): Sheet | { error: string } {
  if (buf.length === 0) return { error: "Plik jest pusty." };
  if (buf.length >= 8 && buf.readUInt32BE(0) === 0xd0cf11e0) return { error: LEGACY_XLS };
  if (isZip(buf)) {
    try {
      return readXlsx(buf, "Zadania");
    } catch (err) {
      if (err instanceof ZipError) return { error: `Nie udało się odczytać pliku Excel: ${err.message}.` };
      return { error: "Nie udało się odczytać pliku Excel. Zapisz go ponownie jako XLSX albo CSV." };
    }
  }
  if (looksBinary(buf)) return { error: "Nie rozpoznaję formatu pliku. Wczytaj CSV albo XLSX." };
  return { sheetName: null, rows: parseCsv(decodeText(buf)), date1904: false };
}

function cellText(cell: Cell | undefined): string {
  if (cell === null || cell === undefined) return "";
  if (typeof cell === "boolean") return cell ? "TAK" : "NIE";
  return String(cell).trim();
}

const FIELD_BY_HEADER = (() => {
  const map = new Map<string, ImportField>();
  for (const col of IMPORT_COLUMNS) {
    map.set(normalizeHeader(col.header), col.field);
    for (const alias of col.aliases) map.set(normalizeHeader(alias), col.field);
  }
  return map;
})();

function mapHeader(row: Cell[]): { columns: Map<ImportField, number>; ignored: string[] } {
  const columns = new Map<ImportField, number>();
  const ignored: string[] = [];
  row.forEach((cell, index) => {
    const raw = cellText(cell);
    if (!raw) return;
    const field = FIELD_BY_HEADER.get(normalizeHeader(raw));
    if (field && !columns.has(field)) columns.set(field, index);
    else ignored.push(raw);
  });
  return { columns, ignored };
}

// ── Daty ─────────────────────────────────────────────────────────────────────

type DateParts = { ymd: string; hm: string | null };

function pad(n: number): string {
  return String(n).padStart(2, "0");
}

function validParts(y: number, m: number, d: number, h?: number, min?: number): DateParts | null {
  const date = new Date(Date.UTC(y, m - 1, d));
  if (date.getUTCFullYear() !== y || date.getUTCMonth() !== m - 1 || date.getUTCDate() !== d) {
    return null;
  }
  if (h !== undefined && (h > 23 || (min ?? 0) > 59)) return null;
  const hm = h === undefined ? null : `${pad(h)}:${pad(min ?? 0)}`;
  return { ymd: `${y}-${pad(m)}-${pad(d)}`, hm: hm === "00:00" ? null : hm };
}

/** Data z komorki: numer seryjny Excela, "RRRR-MM-DD" albo "DD.MM.RRRR", z godzina lub bez. */
function parseDateCell(cell: Cell | undefined, date1904: boolean): DateParts | "invalid" | null {
  if (cell === null || cell === undefined || cell === "") return null;
  if (typeof cell === "number") return excelSerialToParts(cell, date1904) ?? "invalid";
  if (typeof cell === "boolean") return "invalid";
  const text = cell.trim();
  if (!text) return null;
  const time = String.raw`(?:[ T,]+(\d{1,2})[:.](\d{2})(?::\d{2}(?:\.\d+)?)?)?`;
  let m = new RegExp(String.raw`^(\d{4})-(\d{1,2})-(\d{1,2})${time}$`).exec(text);
  if (m) return validParts(+m[1], +m[2], +m[3], m[4] ? +m[4] : undefined, m[5] ? +m[5] : undefined) ?? "invalid";
  m = new RegExp(String.raw`^(\d{1,2})[./-](\d{1,2})[./-](\d{4})${time}$`).exec(text);
  if (m) return validParts(+m[3], +m[2], +m[1], m[4] ? +m[4] : undefined, m[5] ? +m[5] : undefined) ?? "invalid";
  return "invalid";
}

function toInstant(p: DateParts, hasTime: boolean): Date {
  return hasTime ? zonedToInstant(p.ymd, p.hm ?? "00:00") : new Date(`${p.ymd}T00:00:00.000Z`);
}

// ── Slowniki ─────────────────────────────────────────────────────────────────

/** Nazwa do porownan: bez ogonkow, wielkosci liter, roznic w myslnikach i spacjach. */
function foldName(value: string): string {
  return foldText(value).replace(/[‐-―−]/g, "-").replace(/\s+/g, " ").trim();
}

type Person = { id: string; fullName: string; email: string };
type ProjectRef = {
  id: string;
  code: string;
  name: string;
  status: string;
  stages: { id: string; name: string; startDate: Date; endDate: Date }[];
};

function indexBy<T>(items: T[], key: (item: T) => string): Map<string, T[]> {
  const map = new Map<string, T[]>();
  for (const item of items) {
    const k = key(item);
    map.set(k, [...(map.get(k) ?? []), item]);
  }
  return map;
}

/** Projekty, w ktorych uzytkownik zaklada zadania — ta sama regula co `canManageTasksIn`. */
export async function importableProjects(user: CurrentUser): Promise<ProjectRef[]> {
  return prisma.project.findMany({
    where: projectScopeWhere(user.role, user.id),
    select: {
      id: true,
      code: true,
      name: true,
      status: true,
      stages: {
        select: { id: true, name: true, startDate: true, endDate: true },
        orderBy: [{ position: "asc" }, { startDate: "asc" }],
      },
    },
    orderBy: { code: "asc" },
  });
}

export async function activePeople(): Promise<Person[]> {
  return prisma.user.findMany({
    where: { isActive: true },
    select: { id: true, fullName: true, email: true },
    orderBy: { fullName: "asc" },
  });
}

// ── Podglad ──────────────────────────────────────────────────────────────────

export type ResolvedRow = {
  projectId: string;
  stageId: string | null;
  title: string;
  description: string | null;
  kind: TaskKind;
  status: TaskStatus;
  priority: Priority;
  assigneeId: string | null;
  collaboratorIds: string[];
  startAt: Date | null;
  dueDate: Date | null;
  hasTime: boolean;
  estimatedHours: number | null;
  location: string | null;
};

export type PreparedImport = { preview: ImportPreview; resolved: ResolvedRow[] };

export async function prepareImport(
  user: CurrentUser,
  buf: Buffer,
  fileName: string,
  defaultProjectId: string | null,
): Promise<PreparedImport | { error: string }> {
  const sheet = readSheet(buf);
  if ("error" in sheet) return sheet;

  const headerAt = sheet.rows.findIndex((row) => row.some((c) => cellText(c) !== ""));
  if (headerAt < 0) return { error: "Plik jest pusty." };
  const { columns, ignored } = mapHeader(sheet.rows[headerAt]);
  if (!columns.has("title")) {
    return {
      error:
        "W pierwszym wierszu nie ma kolumny „Tytuł”. Zacznij od szablonu albo nazwij kolumny jak w szablonie.",
    };
  }

  const dataRows = sheet.rows
    .map((row, index) => ({ row, line: index + 1 }))
    .slice(headerAt + 1)
    .filter(({ row }) => row.some((c) => cellText(c) !== ""));
  if (dataRows.length === 0) return { error: "Pod nagłówkami nie ma żadnego zadania." };
  if (dataRows.length > IMPORT_MAX_ROWS) {
    return {
      error: `Plik ma ${dataRows.length} wierszy z danymi — jednorazowo można zaimportować najwyżej ${IMPORT_MAX_ROWS}. Podziel plik na części.`,
    };
  }

  const [projects, people] = await Promise.all([importableProjects(user), activePeople()]);
  const projectsByCode = indexBy(projects, (p) => p.code.toUpperCase());
  const projectsByName = indexBy(projects, (p) => foldName(p.name));
  const peopleByEmail = indexBy(people, (p) => p.email.toLowerCase());
  const peopleByName = indexBy(people, (p) => foldName(p.fullName));

  let defaultProject: ProjectRef | null = null;
  if (defaultProjectId) {
    defaultProject = projects.find((p) => p.id === defaultProjectId) ?? null;
    if (!defaultProject) return { error: "Wybrany projekt jest niedostępny." };
    if (defaultProject.status === "CLOSED") {
      return { error: `Projekt ${defaultProject.code} jest zamknięty — wybierz inny.` };
    }
  }

  function findPerson(raw: string): Person | string {
    const hits = raw.includes("@")
      ? (peopleByEmail.get(raw.toLowerCase()) ?? [])
      : (peopleByName.get(foldName(raw)) ?? []);
    if (hits.length === 1) return hits[0];
    if (hits.length > 1) return `„${raw}” pasuje do kilku osób — wpisz e-mail.`;
    return `Nie ma aktywnego użytkownika „${raw}”.`;
  }

  const rows: ImportPreviewRow[] = [];
  const resolved: (ResolvedRow | null)[] = [];

  for (const { row, line } of dataRows) {
    const errors: string[] = [];
    const warnings: string[] = [];
    const at = (field: ImportField): Cell | undefined => {
      const index = columns.get(field);
      return index === undefined ? undefined : row[index];
    };
    const text = (field: ImportField) => cellText(at(field));

    // Tytul
    const title = text("title").replace(/\s+/g, " ");
    if (!title) errors.push("Brak tytułu.");
    else if (title.length < 3) errors.push("Tytuł ma minimum 3 znaki.");
    else if (title.length > 200) errors.push("Tytuł ma najwyżej 200 znaków.");

    // Projekt i etap
    let project: ProjectRef | null = null;
    const projectText = text("project");
    if (projectText) {
      const hits =
        projectsByCode.get(projectText.toUpperCase()) ?? projectsByName.get(foldName(projectText)) ?? [];
      if (hits.length === 1) project = hits[0];
      else if (hits.length > 1) errors.push(`Kilka projektów nazywa się „${projectText}” — wpisz kod.`);
      else errors.push(`Nie znam projektu „${projectText}” albo nie masz do niego dostępu.`);
    } else if (defaultProject) {
      project = defaultProject;
    } else {
      errors.push("Brak projektu — wpisz kod w kolumnie Projekt albo wybierz projekt w oknie importu.");
    }
    if (project?.status === "CLOSED") {
      errors.push(`Projekt ${project.code} jest zamknięty.`);
    }

    let stage: ProjectRef["stages"][number] | null = null;
    const stageText = text("stage");
    if (stageText && project) {
      stage = project.stages.find((s) => foldName(s.name) === foldName(stageText)) ?? null;
      if (!stage) {
        const names = project.stages.map((s) => `„${s.name}”`);
        errors.push(
          `W projekcie ${project.code} nie ma etapu „${stageText}”. ` +
            (names.length
              ? `Etapy: ${names.slice(0, 8).join(", ")}${names.length > 8 ? "…" : ""}.`
              : "Projekt nie ma jeszcze etapów w harmonogramie."),
        );
      }
    }

    // Rodzaj, status, priorytet
    const kindText = text("kind");
    const kind = kindText ? KIND_BY_LABEL.get(normalizeHeader(kindText)) : "TASK";
    if (!kind) errors.push(`Nieznany rodzaj „${kindText}” — wpisz Zadanie, Spotkanie albo Call.`);
    const statusText = text("status");
    const status = statusText ? STATUS_BY_LABEL.get(normalizeHeader(statusText)) : "TODO";
    if (!status) {
      errors.push(
        `Nieznany status „${statusText}” — wpisz ${Object.values(TASK_STATUS_LABEL).join(", ")}.`,
      );
    }
    const priorityText = text("priority");
    const priority = priorityText ? PRIORITY_BY_LABEL.get(normalizeHeader(priorityText)) : "MEDIUM";
    if (!priority) {
      errors.push(
        `Nieznany priorytet „${priorityText}” — wpisz ${Object.values(PRIORITY_LABEL).join(", ")}.`,
      );
    }

    // Ludzie
    let assignee: Person | null = null;
    const assigneeText = text("assignee");
    if (assigneeText) {
      const found = findPerson(assigneeText);
      if (typeof found === "string") errors.push(`Wykonawca: ${found}`);
      else assignee = found;
    }
    const collaborators: Person[] = [];
    for (const raw of text("collaborators").split(/[;,\n]+/).map((s) => s.trim()).filter(Boolean)) {
      const found = findPerson(raw);
      if (typeof found === "string") errors.push(`Współpracownik: ${found}`);
      else if (found.id !== assignee?.id && !collaborators.some((c) => c.id === found.id)) {
        collaborators.push(found);
      }
    }
    if (collaborators.length > 20) errors.push("Najwyżej 20 współpracowników.");

    // Termin
    const startParts = parseDateCell(at("start"), sheet.date1904);
    const dueParts = parseDateCell(at("due"), sheet.date1904);
    if (startParts === "invalid") {
      errors.push(`Start: „${text("start")}” to nie data — wpisz RRRR-MM-DD albo DD.MM.RRRR.`);
    }
    if (dueParts === "invalid") {
      errors.push(`Termin: „${text("due")}” to nie data — wpisz RRRR-MM-DD albo DD.MM.RRRR.`);
    }
    const start = startParts === "invalid" ? null : startParts;
    const due = dueParts === "invalid" ? null : dueParts;
    const hasTime = !!(start?.hm || due?.hm);
    let startAt = start ? toInstant(start, hasTime) : null;
    let dueDate = due ? toInstant(due, hasTime) : null;
    // Spotkanie z samym poczatkiem: koniec jak w oknie dodawania (domyslny czas trwania).
    if (kind && isScheduledKind(kind) && startAt && !dueDate) {
      dueDate = hasTime ? new Date(startAt.getTime() + DEFAULT_DURATION_MIN[kind] * 60_000) : startAt;
    }
    if (kind && startParts !== "invalid" && dueParts !== "invalid") {
      const timing = resolveTiming({ kind, hasTime, startAt, dueDate });
      if ("error" in timing) errors.push(timing.error);
      else ({ startAt, dueDate } = timing);
    }

    // Godziny, miejsce, opis
    let estimatedHours: number | null = null;
    const hoursCell = at("hours");
    if (typeof hoursCell === "number") estimatedHours = hoursCell;
    else if (text("hours")) {
      const n = Number(text("hours").replace(/\s/g, "").replace(",", "."));
      if (Number.isFinite(n)) estimatedHours = n;
      else errors.push(`Godziny szacowane: „${text("hours")}” to nie liczba.`);
    }
    if (estimatedHours !== null && (estimatedHours < 0 || estimatedHours > 1000)) {
      errors.push("Godziny szacowane muszą być między 0 a 1000.");
    }

    let location: string | null = text("location") || null;
    if (location && kind === "TASK") {
      warnings.push("Miejsce pominięte — dotyczy spotkań i calli.");
      location = null;
    }
    if (location && location.length > 500) errors.push("Miejsce / link ma najwyżej 500 znaków.");
    const description = text("description") || null;
    if (description && description.length > 5000) errors.push("Opis ma najwyżej 5000 znaków.");

    // Na koniec ten sam schemat co reczne dodawanie — gdyby reguly API sie rozjechaly.
    if (errors.length === 0 && project && kind && status && priority) {
      const check = taskCreateSchema.safeParse({
        projectId: project.id,
        title,
        description,
        status,
        priority,
        assigneeId: assignee?.id ?? null,
        stageId: stage?.id ?? null,
        estimatedHours,
        kind,
        startAt,
        dueDate,
        hasTime,
        location,
        collaboratorIds: collaborators.map((c) => c.id),
      });
      if (!check.success) errors.push(...check.error.issues.map((i) => i.message));
    }

    // Ostrzezenia (nie blokuja): etap a termin
    const st = stage;
    if (st && errors.length === 0) {
      const stageEnd = new Date(st.endDate.getTime() + 86_400_000 - 1);
      const outside = [startAt, dueDate].some((d) => d && (d < st.startDate || d > stageEnd));
      if (outside) {
        warnings.push(`Termin poza ramami etapu (${formatDateRange(st.startDate, st.endDate, false)}).`);
      }
    }

    rows.push({
      line,
      title,
      projectCode: project?.code ?? (projectText || null),
      stageName: stage?.name ?? (stageText || null),
      kind: kind ?? "TASK",
      status: status ?? "TODO",
      priority: priority ?? "MEDIUM",
      assigneeName: assignee?.fullName ?? (assigneeText || null),
      collaboratorNames: collaborators.map((c) => c.fullName),
      when: startAt || dueDate ? formatWhen(startAt, dueDate, hasTime) : null,
      estimatedHours,
      errors,
      warnings,
    });
    resolved.push(
      errors.length === 0 && project && kind && status && priority
        ? {
            projectId: project.id,
            stageId: stage?.id ?? null,
            title,
            description,
            kind,
            status,
            priority,
            assigneeId: assignee?.id ?? null,
            collaboratorIds: collaborators.map((c) => c.id),
            startAt,
            dueDate,
            hasTime,
            estimatedHours,
            location,
          }
        : null,
    );
  }

  // Duble: w pliku i z zadaniami, ktore juz sa w projekcie. Tylko ostrzezenie —
  // dwa zadania o tym samym tytule bywaja zamierzone (np. w dwoch etapach).
  const projectIds = [...new Set(resolved.flatMap((r) => (r ? [r.projectId] : [])))];
  const existing = projectIds.length
    ? await prisma.task.findMany({
        where: { projectId: { in: projectIds } },
        select: { projectId: true, title: true, code: true },
      })
    : [];
  const existingByKey = new Map(existing.map((t) => [`${t.projectId}|${foldName(t.title)}`, t.code]));
  const seen = new Map<string, number>();
  resolved.forEach((r, i) => {
    if (!r) return;
    const key = `${r.projectId}|${foldName(r.title)}`;
    const earlier = seen.get(key);
    if (earlier !== undefined) rows[i].warnings.push(`Ten sam tytuł co w wierszu ${earlier}.`);
    else seen.set(key, rows[i].line);
    const code = existingByKey.get(key);
    if (code) rows[i].warnings.push(`W projekcie jest już zadanie o tym tytule (${code}).`);
  });

  const valid = resolved.filter(Boolean).length;
  return {
    preview: {
      fileName,
      sheetName: sheet.sheetName,
      rows,
      total: rows.length,
      valid,
      ignoredColumns: ignored,
    },
    resolved: resolved.filter((r): r is ResolvedRow => r !== null),
  };
}

// ── Zapis ────────────────────────────────────────────────────────────────────

/**
 * Zapisuje wszystkie wiersze w jednej transakcji. Wolajacy sprawdza wczesniej,
 * ze podglad nie ma bledow — tu kazdy wiersz jest juz rozwiazany.
 */
export async function commitImport(
  user: CurrentUser,
  rows: ResolvedRow[],
  fileName: string,
): Promise<{ codes: string[]; projectIds: string[] }> {
  const now = new Date();
  const created = await prisma.$transaction(
    async (tx) => {
      const codes = await nextCodes(tx, "ZAD", rows.length);
      const tasks = await tx.task.createManyAndReturn({
        data: rows.map((r, i) => ({
          code: codes[i],
          projectId: r.projectId,
          stageId: r.stageId,
          createdById: user.id,
          title: r.title,
          description: r.description,
          kind: r.kind,
          status: r.status,
          priority: r.priority,
          assigneeId: r.assigneeId,
          estimatedHours: r.estimatedHours,
          startAt: r.startAt,
          dueDate: r.dueDate,
          hasTime: r.hasTime,
          location: r.location,
          completedAt: r.status === "DONE" ? now : null,
        })),
        select: { id: true, code: true, title: true, kind: true, projectId: true },
      });
      // Kolejnosc zwroconych wierszy nie jest gwarantowana — laczymy po kodzie.
      const idByCode = new Map(tasks.map((t) => [t.code, t.id]));
      const collaborators = rows.flatMap((r, i) =>
        r.collaboratorIds.map((userId) => ({ taskId: idByCode.get(codes[i])!, userId })),
      );
      if (collaborators.length) await tx.taskCollaborator.createMany({ data: collaborators });
      return { codes, tasks, idByCode };
    },
    { timeout: 60_000, maxWait: 10_000 },
  );

  const scheduled = created.tasks.filter((t) => isScheduledKind(t.kind)).map((t) => t.id);
  if (scheduled.length) queueGooglePush(scheduled);

  const projectIds = [...new Set(rows.map((r) => r.projectId))];
  for (const projectId of projectIds) await refreshRag(projectId);

  await notifyImported(user, rows, created.codes, created.idByCode);
  await audit(user.id, "IMPORT", "task", null, {
    fileName,
    count: created.codes.length,
    codes: created.codes,
    projectIds,
  });
  return { codes: created.codes, projectIds };
}

/**
 * Jedno powiadomienie na osobe zamiast jednego na zadanie — import 40 zadan nie
 * zasypuje skrzynki. Przy jednym zadaniu tresc jak przy recznym przypisaniu.
 */
async function notifyImported(
  user: CurrentUser,
  rows: ResolvedRow[],
  codes: string[],
  idByCode: Map<string, string>,
): Promise<void> {
  const perUser = new Map<string, { index: number; role: "assignee" | "collaborator" }[]>();
  rows.forEach((r, index) => {
    const add = (userId: string, role: "assignee" | "collaborator") => {
      if (userId === user.id) return;
      perUser.set(userId, [...(perUser.get(userId) ?? []), { index, role }]);
    };
    if (r.assigneeId) add(r.assigneeId, "assignee");
    for (const id of r.collaboratorIds) add(id, "collaborator");
  });
  if (perUser.size === 0) return;

  const projects = await prisma.project.findMany({
    where: { id: { in: [...new Set(rows.map((r) => r.projectId))] } },
    select: { id: true, code: true, name: true },
  });
  const projectById = new Map(projects.map((p) => [p.id, p]));

  for (const [userId, items] of perUser) {
    if (items.length === 1) {
      const { index, role } = items[0];
      const r = rows[index];
      const noun = taskKindNoun(r.kind);
      const title =
        role === "assignee"
          ? `${r.kind === "CALL" ? "Nowy" : "Nowe"} ${noun}: ${codes[index]}`
          : `${r.kind === "TASK" ? "Współpraca przy zadaniu" : `Udział: ${noun}`}: ${codes[index]}`;
      await notify({
        userId,
        kind: "PRZYPISANIE",
        title,
        body: r.title,
        link: `/tasks/${idByCode.get(codes[index])}`,
      });
      continue;
    }
    const projectIds = [...new Set(items.map((i) => rows[i.index].projectId))];
    const only = projectIds.length === 1 ? projectById.get(projectIds[0]) : null;
    await notify({
      userId,
      kind: "PRZYPISANIE",
      title: `${items.length} ${tasksWord(items.length)} z importu — ${user.fullName}`,
      body: only
        ? `${only.code} · ${only.name}`
        : `Projekty: ${projectIds.map((id) => projectById.get(id)?.code).join(", ")}`,
      link: only ? `/tasks?projekt=${only.id}&widok=moje` : "/tasks?widok=moje",
    });
  }
}

/** Etykiety do szablonu i podgladu — jedno zrodlo, zeby lista w Excelu zgadzala sie z importem. */
export const KIND_LABELS = Object.values(TASK_KIND_LABEL);
export const STATUS_LABELS = Object.values(TASK_STATUS_LABEL);
export const PRIORITY_LABELS = Object.values(PRIORITY_LABEL);
