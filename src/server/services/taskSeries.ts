import { prisma } from "@/lib/prisma";
import {
  HORIZON_DAYS,
  MAX_AHEAD,
  addDays,
  occurrenceDay,
  occurrenceDays,
  ruleFromRow,
  timingForDay,
  todayLocal,
  type RecurrenceRule,
} from "@/lib/recurrence";
import { nextCodes } from "@/server/services/counter";
import { activeUserIds } from "@/server/services/tasks";
import { isScheduledKind } from "@/lib/tasks";
import { queueGooglePush } from "@/server/services/googleCalendar";
import { audit } from "@/server/services/audit";

/**
 * Zadania, spotkania i calle cykliczne.
 *
 * Kazde wystapienie to zwykle zadanie (z `seriesId`) — dziala w listach, "Moich
 * zadaniach", wyroznieniach po terminie, komentarzach i kalendarzu bez zadnych
 * wyjatkow. Seria trzyma regule i to, do ktorego dnia wystapienia juz powstaly.
 *
 * Wystapienia powstaja z wyprzedzeniem (7 dni / 5 tygodni / 2 miesiace — zaleznie
 * od czestotliwosci), zawsze co najmniej jedno nadchodzace. Dalsze dochodza same
 * przy uzupelnieniu, ktore wola sie przy wejsciu do aplikacji, feedzie kalendarza,
 * synchronizacji Google i skanie harmonogramu — plan darmowy nie ma crona.
 *
 * Nowe wystapienie jest kopia ostatniego wystapienia, ktore nie jest wyjatkiem
 * (zmienionym "tylko to"). Zmiana "to i kolejne" poprawia wiec takze przyszle.
 */

function ymdOf(date: Date): string {
  return date.toISOString().slice(0, 10);
}

function dateOf(ymd: string): Date {
  return new Date(`${ymd}T00:00:00.000Z`);
}

/** Dane nowej serii dla pierwszego wystapienia (zagniezdzony zapis przy zakladaniu zadania). */
export function seriesCreateData(rule: RecurrenceRule, anchorDay: string) {
  return {
    frequency: rule.frequency,
    interval: rule.interval,
    weekdays: rule.weekdays?.length ? rule.weekdays.join(",") : null,
    anchorDate: dateOf(anchorDay),
    until: rule.until ? dateOf(rule.until) : null,
    count: rule.count,
    generatedThrough: dateOf(anchorDay),
  };
}

/** Sprawdzenie reguly wzgledem pierwszego wystapienia — przed zapisem, zeby oddac 422, nie 500. */
export function recurrenceError(rule: RecurrenceRule, anchorDay: string): string | null {
  if (rule.until && rule.until < anchorDay) {
    return "Koniec powtarzania nie może być przed pierwszym wystąpieniem";
  }
  if (rule.until && rule.until > addDays(anchorDay, 5 * 366)) {
    return "Seria może trwać najwyżej 5 lat — dłuższą załóż ponownie później";
  }
  return null;
}

/**
 * Dni do wygenerowania: do horyzontu, najwyzej `MAX_AHEAD` nadchodzacych naraz,
 * zawsze co najmniej jedno nadchodzace. Pomija dni minione — gdy przez dluzszy
 * czas nikt nie otwieral aplikacji, przegapione wystapienia nie powstaja wstecz
 * jako zalegle.
 */
function planDays(
  rule: RecurrenceRule,
  anchor: string,
  through: string,
  today: string,
): { days: string[]; newThrough: string; exhausted: boolean } {
  const horizonEnd = addDays(today, HORIZON_DAYS[rule.frequency]);
  const days: string[] = [];
  let newThrough = through;

  // Nadchodzace dni serii, ktore juz byly wygenerowane — licza sie do limitu.
  let upcoming = 0;

  for (const day of occurrenceDays(rule, anchor)) {
    if (day <= through) {
      if (day >= today) upcoming += 1;
      continue;
    }
    const hasUpcoming = newThrough >= today;
    if (hasUpcoming && (day > horizonEnd || upcoming >= MAX_AHEAD)) {
      return { days, newThrough, exhausted: false };
    }
    newThrough = day;
    if (day >= today) {
      days.push(day);
      upcoming += 1;
    }
  }
  // Generator sie skonczyl — regula wyczerpana (data konca albo liczba wystapien).
  return { days, newThrough, exhausted: true };
}

const SOURCE_SELECT = {
  id: true,
  projectId: true,
  clientId: true,
  opportunityId: true,
  createdById: true,
  stageId: true,
  title: true,
  description: true,
  priority: true,
  assigneeId: true,
  expertId: true,
  estimatedHours: true,
  kind: true,
  startAt: true,
  dueDate: true,
  hasTime: true,
  location: true,
  contactId: true,
  position: true,
  collaborators: { select: { userId: true } },
  project: { select: { status: true } },
  client: { select: { anonymizedAt: true, ownerId: true } },
  opportunity: { select: { ownerId: true } },
  contact: { select: { anonymizedAt: true } },
} as const;

/**
 * Dogenerowuje wystapienia jednej serii. Zwraca id nowych zadan.
 *
 * Dwa rownolegle uzupelnienia nie zdubluja wystapien: przesuniecie `generatedThrough`
 * idzie warunkowo (na wartosci odczytanej na poczatku), wiec drugie dostaje 0
 * zmienionych wierszy i wycofuje sie, zanim cokolwiek zapisze.
 */
export async function extendSeries(seriesId: string, now: Date = new Date()): Promise<string[]> {
  const today = todayLocal(now);

  const { ids: created, kind } = await prisma.$transaction(
    async (tx): Promise<{ ids: string[]; kind: string | null }> => {
      const none = { ids: [], kind: null };
      const series = await tx.taskSeries.findUnique({ where: { id: seriesId } });
      if (!series || series.endedAt) return none;

      const rule = ruleFromRow(series);
      const through = ymdOf(series.generatedThrough);
      const plan = planDays(rule, ymdOf(series.anchorDate), through, today);
      if (plan.newThrough === through && !plan.exhausted) return none;

      // Wzor: ostatnie wystapienie, ktore nie jest wyjatkiem; bez takiego — ostatnie w ogole.
      const source =
        (await tx.task.findFirst({
          where: { seriesId, seriesException: false },
          orderBy: { dueDate: "desc" },
          select: SOURCE_SELECT,
        })) ??
        (await tx.task.findFirst({
          where: { seriesId },
          orderBy: { dueDate: "desc" },
          select: SOURCE_SELECT,
        }));

      // Seria bez wystapien, zamknietego projektu albo zanonimizowanego klienta — koniec.
      const dead =
        !source ||
        !source.dueDate ||
        source.project?.status === "CLOSED" ||
        !!source.client?.anonymizedAt;

      const claimed = await tx.taskSeries.updateMany({
        where: { id: seriesId, generatedThrough: series.generatedThrough, endedAt: null },
        data: {
          generatedThrough: dateOf(plan.newThrough),
          ...(dead || plan.exhausted ? { endedAt: now } : {}),
        },
      });
      if (claimed.count !== 1 || dead || plan.days.length === 0) return none;

      // Nieaktywnym kontom nie przypisuje sie pracy. Zadanie CRM zawsze ma wykonawce:
      // wtedy opiekun szansy, opiekun klienta albo autor serii.
      const people = [
        source.assigneeId,
        source.opportunity?.ownerId,
        source.client?.ownerId,
        source.createdById,
        ...source.collaborators.map((c) => c.userId),
      ];
      const active = await activeUserIds(people);
      const assigneeId =
        source.assigneeId && active.has(source.assigneeId)
          ? source.assigneeId
          : source.clientId
            ? ([source.opportunity?.ownerId, source.client?.ownerId, source.createdById].find(
                (id): id is string => !!id && active.has(id),
              ) ?? null)
            : null;
      const collaboratorIds = source.collaborators
        .map((c) => c.userId)
        .filter((id) => active.has(id) && id !== assigneeId);

      const codes = await nextCodes(tx, "ZAD", plan.days.length);
      const ids: string[] = [];
      for (const [i, day] of plan.days.entries()) {
        const timing = timingForDay(
          { startAt: source.startAt, dueDate: source.dueDate!, hasTime: source.hasTime },
          day,
        );
        const task = await tx.task.create({
          data: {
            code: codes[i],
            projectId: source.projectId,
            clientId: source.clientId,
            opportunityId: source.opportunityId,
            createdById: source.createdById,
            stageId: source.stageId,
            title: source.title,
            description: source.description,
            status: "TODO",
            priority: source.priority,
            assigneeId,
            expertId: source.expertId,
            estimatedHours: source.estimatedHours,
            kind: source.kind,
            hasTime: source.hasTime,
            startAt: timing.startAt,
            dueDate: timing.dueDate,
            location: source.location,
            contactId: source.contact?.anonymizedAt ? null : source.contactId,
            position: source.position,
            seriesId,
            collaborators: { create: collaboratorIds.map((userId) => ({ userId })) },
          },
          select: { id: true },
        });
        ids.push(task.id);
      }
      return { ids, kind: source.kind };
    },
    { timeout: 20_000 },
  );

  if (created.length > 0) {
    await audit(null, "GENERATE", "taskSeries", seriesId, { created: created.length });
    if (kind && isScheduledKind(kind)) queueGooglePush(created);
  }
  return created;
}

const TOP_UP_INTERVAL_MS = 10 * 60_000;
let lastTopUpAt = 0;
let running: Promise<number> | null = null;

/**
 * Uzupelnia wszystkie aktywne serie. Wolane przy zwyklym ruchu, wiec dlawione:
 * najwyzej raz na 10 minut na proces (i tak nic sie nie zmienia czesciej —
 * wystapienia powstaja z tygodniowym albo dluzszym wyprzedzeniem).
 * Zwraca liczbe nowych wystapien.
 */
export async function topUpRecurringTasks(options: { force?: boolean } = {}): Promise<number> {
  if (running) return running;
  if (!options.force && Date.now() - lastTopUpAt < TOP_UP_INTERVAL_MS) return 0;
  lastTopUpAt = Date.now();

  running = (async () => {
    const series = await prisma.taskSeries.findMany({ where: { endedAt: null }, select: { id: true } });
    let total = 0;
    for (const { id } of series) {
      try {
        total += (await extendSeries(id)).length;
      } catch (err) {
        // Jedna zepsuta seria nie moze zatrzymac reszty.
        console.error(`[serie] uzupelnienie serii ${id} nieudane`, err);
      }
    }
    return total;
  })().finally(() => {
    running = null;
  });
  return running;
}

/**
 * Pozniejsze, niezamkniete wystapienia tej samej serii — do zmian "to i kolejne".
 * Zamkniete zostaja: to historia, ktora sie odbyla.
 */
export async function followingOccurrences(task: { id: string; seriesId: string | null; dueDate: Date | null }) {
  if (!task.seriesId || !task.dueDate) return [];
  return prisma.task.findMany({
    where: {
      seriesId: task.seriesId,
      id: { not: task.id },
      dueDate: { gt: task.dueDate },
      status: { not: "DONE" },
    },
    select: {
      id: true,
      startAt: true,
      dueDate: true,
      hasTime: true,
      assigneeId: true,
      projectId: true,
      createdById: true,
      project: { select: { ownerId: true } },
      client: { select: { ownerId: true } },
      opportunity: { select: { ownerId: true } },
      collaborators: { select: { userId: true } },
    },
    orderBy: { dueDate: "asc" },
  });
}

/** Termin kolejnego wystapienia po zmianie godziny wzoru — dzien zostaje, godzina i dlugosc ida za wzorem. */
export function retimeOccurrence(
  occurrence: { dueDate: Date | null; hasTime: boolean },
  pattern: { startAt: Date | null; dueDate: Date; hasTime: boolean },
) {
  const day = occurrenceDay({ dueDate: occurrence.dueDate!, hasTime: occurrence.hasTime });
  return timingForDay(pattern, day);
}

/**
 * Konczy powtarzanie po wskazanym wystapieniu: usuwa pozniejsze niezamkniete
 * wystapienia i zamyka serie. Zwraca id usunietych zadan i osoby, ktorych
 * kalendarze trzeba poprawic.
 */
export async function endSeriesAfter(
  task: { id: string; seriesId: string; dueDate: Date | null },
  options: { includeSelf?: boolean } = {},
): Promise<{ deletedIds: string[]; people: string[] }> {
  const following = await followingOccurrences(task);
  const ids = [...(options.includeSelf ? [task.id] : []), ...following.map((t) => t.id)];
  const peopleRows = await prisma.task.findMany({
    where: { id: { in: ids } },
    select: { assigneeId: true, collaborators: { select: { userId: true } } },
  });
  const people = [
    ...new Set(
      peopleRows.flatMap((t) => [t.assigneeId, ...t.collaborators.map((c) => c.userId)]).filter(
        (id): id is string => !!id,
      ),
    ),
  ];

  await prisma.$transaction([
    prisma.task.deleteMany({ where: { id: { in: ids } } }),
    prisma.taskSeries.updateMany({
      where: { id: task.seriesId, endedAt: null },
      data: { endedAt: new Date() },
    }),
  ]);
  return { deletedIds: ids, people };
}
