import { createHash } from "node:crypto";
import { after } from "next/server";
import { prisma } from "@/lib/prisma";
import type { Role } from "@/lib/domain";
import { projectScopeWhere } from "@/lib/rbac";
import {
  getValidAccessToken,
  googleCalendarConfigured,
  hasCalendarScope,
} from "@/server/services/googleOAuth";
import {
  collectScheduledTasks,
  SCHEDULED_HISTORY_DAYS,
  type ScheduledTaskEvent,
} from "@/server/services/calendar";

/**
 * Synchronizacja z Google Calendar (spec 09) — jednokierunkowa: ELEVATE OS
 * wypycha wydarzenia, nic nie wraca. Zmiany zrobione w Google zostaną nadpisane
 * przy kolejnej synchronizacji.
 *
 * Wydarzenia lądują w **osobnym kalendarzu** „ELEVATE OS", zakładanym w koncie
 * użytkownika — nie mieszamy terminów projektowych z jego kalendarzem prywatnym,
 * a odłączenie integracji da się zrobić jednym usunięciem kalendarza po stronie Google.
 *
 * Dwie drogi:
 *  - pełna synchronizacja (przycisk, harmonogram) — wypycha wszystko i usuwa
 *    z kalendarza wydarzenia, których w ELEVATE już nie ma;
 *  - wypchnięcie zmiany — po zapisie, przesunięciu albo usunięciu spotkania / callu
 *    poprawia tylko jego wydarzenie, u osób, które już raz zsynchronizowały kalendarz.
 */

const API = "https://www.googleapis.com/calendar/v3";
const CALENDAR_NAME = "ELEVATE OS";

/** Znacznik w wydarzeniu: „to nasze" — sprzątanie nie dotyka niczego innego. */
const OWN_EVENT_PROPERTY = "elevateOs";

export type SyncResult = {
  created: number;
  updated: number;
  removed: number;
  total: number;
  calendarId: string;
};

async function googleFetch(
  accessToken: string,
  path: string,
  init?: RequestInit,
): Promise<Response> {
  return fetch(`${API}${path}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": "application/json",
      ...(init?.headers ?? {}),
    },
  });
}

/**
 * Identyfikator wydarzenia budowany deterministycznie z id encji.
 * Google wymaga znaków a–v i 0–9, długość 5–1024 — cuid tego nie spełnia,
 * więc bierzemy skrót heksadecymalny przemapowany na dozwolony alfabet.
 */
function eventId(kind: string, entityId: string): string {
  const digest = createHash("sha1").update(`${kind}:${entityId}`).digest("hex");
  // hex ma 0-9a-f, a Google dopuszcza 0-9a-v — hex mieści się w całości.
  return `elevate${digest}`;
}

/** Znajduje kalendarz „ELEVATE OS" albo zakłada nowy. */
async function ensureCalendar(userId: string, accessToken: string): Promise<string> {
  const link = await prisma.googleCalendarLink.findUnique({ where: { userId } });

  if (link?.calendarId) {
    // Kalendarz mogl zostac skasowany po stronie Google — wtedy zakladamy nowy.
    const check = await googleFetch(accessToken, `/calendars/${encodeURIComponent(link.calendarId)}`);
    if (check.ok) return link.calendarId;
  }

  const res = await googleFetch(accessToken, "/calendars", {
    method: "POST",
    body: JSON.stringify({
      summary: CALENDAR_NAME,
      description: "Kamienie milowe, spotkania i terminy projektów z ELEVATE OS (AdviseYou).",
      timeZone: "Europe/Warsaw",
    }),
  });

  if (!res.ok) {
    throw new Error(`Nie udało się utworzyć kalendarza (${res.status}): ${(await res.text()).slice(0, 200)}`);
  }

  const created = (await res.json()) as { id: string };
  await prisma.googleCalendarLink.update({
    where: { userId },
    data: { calendarId: created.id },
  });
  return created.id;
}

type PlannedEvent = {
  id: string;
  summary: string;
  description: string;
  date: Date;
  /** Koniec; bez niego — jeden dzien albo godzina od poczatku. */
  end?: Date;
  location?: string | null;
  allDay: boolean;
};

/** Wydarzenia do wypchnięcia — ten sam zakres widoczności co feed iCal. */
async function collectEvents(userId: string, role: Role): Promise<PlannedEvent[]> {
  const scope = projectScopeWhere(role, userId);

  const [milestones, meetings, deadlines, scheduled] = await Promise.all([
    prisma.milestone.findMany({
      where: { project: scope },
      include: { project: { select: { code: true, name: true } } },
    }),
    prisma.meetingNote.findMany({
      where: { OR: [{ project: scope }, { projectId: null }] },
      include: {
        project: { select: { code: true, name: true } },
        client: { select: { name: true } },
      },
    }),
    prisma.project.findMany({
      where: { ...scope, status: { not: "CLOSED" }, endDate: { not: null } },
      select: { id: true, code: true, name: true, endDate: true },
    }),
    collectScheduledTasks(userId),
  ]);

  const events: PlannedEvent[] = [];

  for (const m of milestones) {
    events.push({
      id: eventId("milestone", m.id),
      summary: `${m.completedAt ? "✓ " : ""}Kamień milowy: ${m.name}`,
      description: `${m.project.code} — ${m.project.name}${m.description ? `\n${m.description}` : ""}`,
      date: m.dueDate,
      allDay: true,
    });
  }

  for (const note of meetings) {
    const context = note.project
      ? `${note.project.code} — ${note.project.name}`
      : (note.client?.name ?? "spotkanie");
    events.push({
      id: eventId("meeting", note.id),
      summary: `Spotkanie: ${note.title}`,
      description: [context, note.attendees ? `Uczestnicy: ${note.attendees}` : null, note.content]
        .filter(Boolean)
        .join("\n"),
      date: note.meetingDate,
      allDay: false,
    });
  }

  for (const project of deadlines) {
    events.push({
      id: eventId("deadline", project.id),
      summary: `Termin projektu: ${project.code}`,
      description: project.name,
      date: project.endDate!,
      allDay: true,
    });
  }

  // Spotkania i calle z CRM i projektow — z prawdziwymi godzinami od-do.
  for (const event of scheduled) events.push(scheduledToPlanned(event));

  return events;
}

/** Spotkanie albo call w postaci wydarzenia do wypchnięcia. */
function scheduledToPlanned(event: ScheduledTaskEvent): PlannedEvent {
  return {
    id: eventId("task", event.id),
    summary: event.summary,
    description: event.description,
    date: event.start,
    end: event.end,
    location: event.location,
    allDay: event.allDay,
  };
}

function toGoogleEvent(event: PlannedEvent) {
  const timing = event.allDay
    ? {
        start: { date: event.date.toISOString().slice(0, 10) },
        // Koniec wydarzenia calodniowego jest wylaczny — dzien po ostatnim dniu.
        end: {
          date: new Date((event.end ?? event.date).getTime() + 86_400_000).toISOString().slice(0, 10),
        },
      }
    : {
        start: { dateTime: event.date.toISOString(), timeZone: "Europe/Warsaw" },
        end: {
          dateTime: (event.end ?? new Date(event.date.getTime() + 3_600_000)).toISOString(),
          timeZone: "Europe/Warsaw",
        },
      };

  return {
    id: event.id,
    // Wydarzenie usuniete wczesniej (np. przy odwolaniu spotkania) wraca przy ponownym zapisie.
    status: "confirmed",
    summary: event.summary,
    description: event.description,
    ...(event.location ? { location: event.location } : {}),
    source: { title: "ELEVATE OS", url: process.env.AUTH_URL ?? "http://localhost:3002" },
    extendedProperties: { private: { [OWN_EVENT_PROPERTY]: "1" } },
    ...timing,
  };
}

function eventsPath(calendarId: string): string {
  return `/calendars/${encodeURIComponent(calendarId)}/events`;
}

/**
 * Wstawia wydarzenie albo je aktualizuje. Najpierw `insert`; konflikt `409`
 * znaczy, że wydarzenie o tym id już istnieje — wtedy `PUT`. Dzięki
 * deterministycznym id ponowna synchronizacja nigdy nie duplikuje wpisów.
 */
async function upsertEvent(
  accessToken: string,
  calendarId: string,
  event: PlannedEvent,
): Promise<"created" | "updated"> {
  const body = JSON.stringify(toGoogleEvent(event));
  const insert = await googleFetch(accessToken, eventsPath(calendarId), { method: "POST", body });
  if (insert.ok) return "created";

  if (insert.status === 409) {
    const update = await googleFetch(accessToken, `${eventsPath(calendarId)}/${event.id}`, {
      method: "PUT",
      body,
    });
    if (update.ok) return "updated";
    throw new Error(
      `Aktualizacja wydarzenia nieudana (${update.status}): ${(await update.text()).slice(0, 160)}`,
    );
  }

  throw new Error(`Zapis wydarzenia nieudany (${insert.status}): ${(await insert.text()).slice(0, 160)}`);
}

/** Usuwa wydarzenie. Brak wydarzenia (404) albo już usunięte (410) to też sukces. */
async function deleteEvent(accessToken: string, calendarId: string, id: string): Promise<boolean> {
  const res = await googleFetch(accessToken, `${eventsPath(calendarId)}/${id}`, { method: "DELETE" });
  if (res.ok || res.status === 404 || res.status === 410) return res.ok;
  throw new Error(`Usunięcie wydarzenia nieudane (${res.status}): ${(await res.text()).slice(0, 160)}`);
}

/** Id naszych wydarzeń w kalendarzu, które kończą się po `timeMin`. */
async function listOwnEventIds(accessToken: string, calendarId: string, timeMin: Date): Promise<string[]> {
  const ids: string[] = [];
  let pageToken: string | undefined;
  do {
    const params = new URLSearchParams({
      privateExtendedProperty: `${OWN_EVENT_PROPERTY}=1`,
      timeMin: timeMin.toISOString(),
      maxResults: "2500",
      showDeleted: "false",
    });
    if (pageToken) params.set("pageToken", pageToken);
    const res = await googleFetch(accessToken, `${eventsPath(calendarId)}?${params.toString()}`);
    if (!res.ok) {
      throw new Error(`Odczyt kalendarza nieudany (${res.status}): ${(await res.text()).slice(0, 160)}`);
    }
    const body = (await res.json()) as { items?: { id: string }[]; nextPageToken?: string };
    ids.push(...(body.items ?? []).map((item) => item.id));
    pageToken = body.nextPageToken;
  } while (pageToken);
  return ids;
}

/**
 * Pełna synchronizacja kalendarza użytkownika: wypycha wszystkie wydarzenia,
 * a potem usuwa nasze wydarzenia, których w ELEVATE już nie ma (usunięte
 * spotkanie, odpięty uczestnik, skasowany kamień milowy). Sprzątanie obejmuje
 * ten sam zakres czasu co feed — starszej historii nie ruszamy.
 */
export async function syncToGoogleCalendar(userId: string, role: Role): Promise<SyncResult> {
  const granted = await prisma.googleCalendarLink.findUnique({ where: { userId }, select: { scope: true } });
  if (granted && !hasCalendarScope(granted.scope)) {
    throw new Error(
      "Połączenie z Google nie ma uprawnienia do kalendarza „ELEVATE OS” — kliknij „Rozłącz” i połącz konto ponownie (przy zgodzie zostaw zaznaczony dostęp do kalendarza).",
    );
  }
  const accessToken = await getValidAccessToken(userId);
  if (!accessToken) {
    throw new Error("Brak ważnego połączenia z Google — połącz konto ponownie");
  }

  const calendarId = await ensureCalendar(userId, accessToken);
  const events = await collectEvents(userId, role);

  let created = 0;
  let updated = 0;
  for (const event of events) {
    if ((await upsertEvent(accessToken, calendarId, event)) === "created") created += 1;
    else updated += 1;
  }

  const planned = new Set(events.map((e) => e.id));
  const since = new Date(Date.now() - SCHEDULED_HISTORY_DAYS * 86_400_000);
  let removed = 0;
  for (const id of await listOwnEventIds(accessToken, calendarId, since)) {
    if (planned.has(id)) continue;
    if (await deleteEvent(accessToken, calendarId, id)) removed += 1;
  }

  await prisma.googleCalendarLink.update({
    where: { userId },
    data: {
      lastSyncAt: new Date(),
      lastSyncCount: events.length,
      lastSyncError: null,
    },
  });

  return { created, updated, removed, total: events.length, calendarId };
}

/**
 * Wypycha zmianę kilku zadań do kalendarzy osób, których dotyczą — bez pełnej
 * synchronizacji. Dla każdego zadania: jeśli osoba nadal ma je w kalendarzu
 * (spotkanie albo call, w którym bierze udział), wydarzenie jest zapisywane;
 * jeśli nie (usunięte, zmienione w zwykłe zadanie, osoba odpięta) — usuwane.
 *
 * `alsoUserIds` to osoby sprzed zmiany: odpięty uczestnik albo wykonawca
 * usuniętego zadania nie wynikają już z bazy, a ich wydarzenie trzeba skasować.
 * Obsługiwane są konta, które choć raz zsynchronizowały kalendarz (mają go założonego).
 */
export async function pushTasksToGoogle(taskIds: string[], alsoUserIds: string[] = []): Promise<void> {
  if (!googleCalendarConfigured() || taskIds.length === 0) return;

  const tasks = await prisma.task.findMany({
    where: { id: { in: taskIds } },
    select: { assigneeId: true, collaborators: { select: { userId: true } } },
  });
  const userIds = new Set<string>(alsoUserIds);
  for (const t of tasks) {
    if (t.assigneeId) userIds.add(t.assigneeId);
    for (const c of t.collaborators) userIds.add(c.userId);
  }
  if (userIds.size === 0) return;

  const links = await prisma.googleCalendarLink.findMany({
    where: { userId: { in: [...userIds] }, calendarId: { not: null }, user: { isActive: true } },
    select: { userId: true, calendarId: true, scope: true },
  });

  for (const link of links) {
    if (!hasCalendarScope(link.scope)) continue;
    try {
      const accessToken = await getValidAccessToken(link.userId);
      if (!accessToken) continue;
      const visible = await collectScheduledTasks(link.userId, { taskIds });
      const visibleIds = new Set(visible.map((e) => e.id));
      for (const event of visible) {
        await upsertEvent(accessToken, link.calendarId!, scheduledToPlanned(event));
      }
      for (const id of taskIds) {
        if (!visibleIds.has(id)) await deleteEvent(accessToken, link.calendarId!, eventId("task", id));
      }
    } catch (err) {
      // Awaria u jednej osoby nie zatrzymuje reszty; pelna synchronizacja i tak to wyrowna.
      await recordSyncError(link.userId, err instanceof Error ? err.message : "Nieznany błąd synchronizacji");
    }
  }
}

/**
 * Wypchnięcie zmiany po odpowiedzi — zapis zadania nie czeka na Google.
 * Poza obsługą żądania (skrypt, test) po prostu startuje w tle.
 */
export function queueGooglePush(taskIds: string[], alsoUserIds: string[] = []): void {
  if (!googleCalendarConfigured() || taskIds.length === 0) return;
  const run = () =>
    pushTasksToGoogle(taskIds, alsoUserIds).catch((err) => {
      console.error("[google] wypchniecie zmiany nieudane", err);
    });
  try {
    after(run);
  } catch {
    void run();
  }
}

/** Zapisuje przyczynę nieudanej synchronizacji, żeby użytkownik ją zobaczył. */
export async function recordSyncError(userId: string, message: string): Promise<void> {
  await prisma.googleCalendarLink
    .update({ where: { userId }, data: { lastSyncError: message } })
    .catch(() => {});
}
