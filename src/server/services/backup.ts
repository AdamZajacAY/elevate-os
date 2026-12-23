import { mkdir, readdir, stat, unlink, writeFile } from "node:fs/promises";
import { gunzipSync, gzipSync } from "node:zlib";
import path from "node:path";
import { prisma } from "@/lib/prisma";
import { todayLocal } from "@/lib/recurrence";
import { audit } from "@/server/services/audit";
import { DAILY_BACKUP_KEEP } from "@/lib/retention";

/**
 * Kopie zapasowe (spec 10).
 *
 * Na SQLite robilismy `VACUUM INTO`. Po przejsciu na Postgres tamta droga
 * odpada, a `pg_dump` wymaga binarki, ktorej obraz Rendera nie ma. Robimy wiec
 * **zrzut logiczny przez Prisme**: JSON ze wszystkimi tabelami. Dziala wszedzie,
 * bez zaleznosci zewnetrznych, i jest przenosny — da sie go zaladowac do innej bazy.
 *
 * Dwie formy:
 *  - **kopia dzienna** — automatyczna, raz dziennie, trzymana w bazie (gzip) przez
 *    14 dni. Plan darmowy Rendera nie ma ani crona, ani trwalego dysku, wiec kopie
 *    wyzwala pierwszy ruch w aplikacji danego dnia (wejscie, feed kalendarza, skan).
 *    Dzien bez ruchu to dzien bez zmian w danych — kopia nie jest wtedy potrzebna;
 *  - **kopia reczna** — Administrator pobiera ja na swoj dysk.
 *
 * Kopia w tej samej bazie chroni przed pomylka w danych (usuniecie, zla migracja),
 * nie przed utrata calej bazy — od tego sa kopie zarzadzane przez hosting
 * (plan platny bazy) albo pobierana regularnie kopia reczna.
 */

/** Ile kopii dziennych trzymamy — tyle tez najdluzej zyja w kopiach dane zanonimizowanych osob. */
export const DAILY_KEEP = DAILY_BACKUP_KEEP;
const DISK_KEEP_LAST = 10;

/** Katalog kopii na dysku; brak zmiennej = kopie nie trafiaja na dysk (np. na Renderze). */
function backupDir(): string | null {
  const dir = process.env.BACKUP_DIR;
  if (dir) return path.isAbsolute(dir) ? dir : path.join(process.cwd(), dir);
  // Lokalnie domyslnie zapisujemy — wygodne przy pracy z danymi demonstracyjnymi.
  return process.env.NODE_ENV === "production" ? null : path.join(process.cwd(), "backups");
}

export type BackupFile = { name: string; sizeBytes: number; createdAt: string };

/**
 * Zrzut tabel. Kolejnosc ma znaczenie przy odtwarzaniu — najpierw encje, na ktore
 * wskazuja klucze obce (uzytkownicy przed projektami, serie przed zadaniami).
 *
 * Celowo poza kopia: polaczenia z Google (tokeny i tak dzialaja tylko z tym samym
 * `AUTH_SECRET` — po odtworzeniu laczy sie konto ponownie), jednorazowe linki
 * logowania i proby logowania (dane ulotne), same kopie dzienne.
 */
async function dumpAllTables() {
  const queries = {
    // Token kalendarza jest w bazie jawny i sam w sobie otwiera feed z terminami —
    // nie wynosimy go w pliku kopii. Po odtworzeniu kazdy generuje nowy adres subskrypcji.
    // Sekret weryfikacji dwuetapowej zostaje: jest zaszyfrowany, a bez niego odtworzone
    // konta z wlaczona weryfikacja nie moglyby sie zalogowac.
    users: prisma.user.findMany({ omit: { calendarToken: true } }),
    clients: prisma.client.findMany(),
    contacts: prisma.clientContact.findMany(),
    opportunities: prisma.opportunity.findMany(),
    projects: prisma.project.findMany(),
    projectMembers: prisma.projectMember.findMany(),
    stages: prisma.projectStage.findMany(),
    experts: prisma.externalExpert.findMany(),
    taskSeries: prisma.taskSeries.findMany(),
    tasks: prisma.task.findMany(),
    taskCollaborators: prisma.taskCollaborator.findMany(),
    timeLogs: prisma.timeLog.findMany(),
    checklistTemplates: prisma.checklistTemplate.findMany(),
    checklistTemplateItems: prisma.checklistTemplateItem.findMany(),
    projectChecklist: prisma.projectChecklistItem.findMany(),
    projectExperts: prisma.projectExpert.findMany(),
    risks: prisma.risk.findMany(),
    milestones: prisma.milestone.findMany(),
    statusReports: prisma.statusReport.findMany(),
    meetingNotes: prisma.meetingNote.findMany(),
    meetingNoteItems: prisma.meetingNoteItem.findMany(),
    comments: prisma.comment.findMany(),
    notes: prisma.note.findMany(),
    notifications: prisma.notification.findMany(),
    configLabels: prisma.configLabel.findMany(),
    improvements: prisma.improvement.findMany(),
    counters: prisma.counter.findMany(),
    gdprRequests: prisma.gdprRequest.findMany(),
    kpiDefinitions: prisma.kpiDefinition.findMany(),
    kpiEntries: prisma.kpiEntry.findMany(),
    objectives: prisma.objective.findMany(),
    keyResults: prisma.keyResult.findMany(),
    keyResultCheckIns: prisma.keyResultCheckIn.findMany(),
    auditLog: prisma.auditLog.findMany(),
  };
  // Po kolei, nie Promise.all — 34 rownolegle zapytania zajmowalyby cala pule polaczen
  // darmowej bazy, a kopia dzienna leci w tle obok zwyklego ruchu.
  const tables: Record<string, unknown[]> = {};
  for (const [name, query] of Object.entries(queries)) tables[name] = await query;

  return {
    format: "elevate-os-backup-v1",
    createdAt: new Date().toISOString(),
    tables,
  };
}

function serialize(dump: Awaited<ReturnType<typeof dumpAllTables>>): string {
  return JSON.stringify(dump, null, 2);
}

/**
 * Tworzy kopie reczna i zwraca jej tresc. Zapis na dysk jest opcjonalny — wolajacy
 * moze chciec wylacznie oddac plik do pobrania.
 */
export async function createBackup(
  label: "reczna" | "auto" = "reczna",
): Promise<{ name: string; content: string; persisted: boolean }> {
  const content = serialize(await dumpAllTables());
  const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
  const name = `elevate-${label}-${stamp}.json`;
  const persisted = await writeToDisk(name, content);
  return { name, content, persisted };
}

async function writeToDisk(name: string, content: string): Promise<boolean> {
  const dir = backupDir();
  if (!dir) return false;
  await mkdir(dir, { recursive: true });
  await writeFile(path.join(dir, name), content, "utf8");
  await pruneDiskBackups();
  return true;
}

export async function listBackups(): Promise<BackupFile[]> {
  const dir = backupDir();
  if (!dir) return [];
  try {
    const names = await readdir(dir);
    const files = await Promise.all(
      names
        .filter((n) => n.endsWith(".json"))
        .map(async (name) => {
          const info = await stat(path.join(dir, name));
          return { name, sizeBytes: info.size, createdAt: info.birthtime.toISOString() };
        }),
    );
    return files.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  } catch {
    return [];
  }
}

async function pruneDiskBackups(): Promise<void> {
  const dir = backupDir();
  if (!dir) return;
  const stale = (await listBackups()).slice(DISK_KEEP_LAST);
  for (const file of stale) {
    await unlink(path.join(dir, file.name)).catch(() => {});
  }
}

// ── Kopia dzienna ───────────────────────────────────────────────────────────

export type DailyBackupInfo = {
  id: string;
  day: string;
  fileName: string;
  sizeBytes: number;
  compressedBytes: number;
  createdAt: string;
};

const CHECK_INTERVAL_MS = 10 * 60_000;
let lastCheckAt = 0;
let running: Promise<DailyBackupInfo | null> | null = null;

function isUniqueViolation(err: unknown): boolean {
  return typeof err === "object" && err !== null && (err as { code?: string }).code === "P2002";
}

/**
 * Robi dzisiejsza kopie, jesli jeszcze jej nie ma. Wolane przy zwyklym ruchu, wiec
 * dlawione: sprawdzenie najwyzej raz na 10 minut na proces. Unikalny dzien w bazie
 * chroni przed druga kopia z rownoleglego wywolania (albo drugiej instancji).
 * Zwraca nowa kopie albo null, gdy dzisiejsza juz jest.
 */
export async function ensureDailyBackup(options: { force?: boolean } = {}): Promise<DailyBackupInfo | null> {
  if (running) return running;
  if (!options.force && Date.now() - lastCheckAt < CHECK_INTERVAL_MS) return null;
  lastCheckAt = Date.now();

  running = (async () => {
    const day = todayLocal();
    const dayDate = new Date(`${day}T00:00:00.000Z`);
    const existing = await prisma.dailyBackup.findUnique({ where: { day: dayDate }, select: { id: true } });
    if (existing) return null;

    const content = serialize(await dumpAllTables());
    const compressed = gzipSync(content);
    const fileName = `elevate-dzienna-${day}.json`;
    let row;
    try {
      row = await prisma.dailyBackup.create({
        data: {
          day: dayDate,
          fileName,
          content: new Uint8Array(compressed),
          sizeBytes: Buffer.byteLength(content),
          compressedBytes: compressed.length,
        },
        select: { id: true, day: true, fileName: true, sizeBytes: true, compressedBytes: true, createdAt: true },
      });
    } catch (err) {
      if (isUniqueViolation(err)) return null; // ktos zdazyl pierwszy
      throw err;
    }

    // Starsze niz 14 ostatnich znikaja — to takze granica, do ktorej w kopiach zyja
    // dane osob zanonimizowanych (RODO).
    const keep = await prisma.dailyBackup.findMany({
      orderBy: { day: "desc" },
      take: DAILY_KEEP,
      select: { id: true },
    });
    const pruned = await prisma.dailyBackup.deleteMany({ where: { id: { notIn: keep.map((k) => k.id) } } });

    // Z trwalym dyskiem (BACKUP_DIR) kopia trafia tez na dysk.
    await writeToDisk(fileName, content).catch((err) => console.error("[backup] zapis na dysk nieudany", err));

    await audit(null, "BACKUP", "database", row.id, {
      kind: "dzienna",
      day,
      bytes: row.sizeBytes,
      compressedBytes: row.compressedBytes,
      pruned: pruned.count,
    });
    return toInfo(row);
  })().finally(() => {
    running = null;
  });
  return running;
}

function toInfo(row: {
  id: string;
  day: Date;
  fileName: string;
  sizeBytes: number;
  compressedBytes: number;
  createdAt: Date;
}): DailyBackupInfo {
  return {
    id: row.id,
    day: row.day.toISOString().slice(0, 10),
    fileName: row.fileName,
    sizeBytes: row.sizeBytes,
    compressedBytes: row.compressedBytes,
    createdAt: row.createdAt.toISOString(),
  };
}

/** Lista kopii dziennych, od najnowszej — bez tresci. */
export async function listDailyBackups(): Promise<DailyBackupInfo[]> {
  const rows = await prisma.dailyBackup.findMany({
    orderBy: { day: "desc" },
    select: { id: true, day: true, fileName: true, sizeBytes: true, compressedBytes: true, createdAt: true },
  });
  return rows.map(toInfo);
}

/** Tresc kopii dziennej (rozpakowany JSON) do pobrania. */
export async function readDailyBackup(id: string): Promise<{ fileName: string; content: Buffer } | null> {
  const row = await prisma.dailyBackup.findUnique({ where: { id }, select: { fileName: true, content: true } });
  if (!row) return null;
  return { fileName: row.fileName, content: gunzipSync(Buffer.from(row.content)) };
}
