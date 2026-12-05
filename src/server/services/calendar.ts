import { prisma } from "@/lib/prisma";
import type { Role } from "@/lib/domain";
import { projectScopeWhere } from "@/lib/rbac";
import { DEFAULT_DURATION_MIN } from "@/lib/tasks";
import type { TaskKind } from "@/lib/domain";

/**
 * Kalendarz (spec 09) — "spotkania z klientem i kamienie milowe widoczne poza
 * narzędziem, wydarzenia synchronizowane jednokierunkowo".
 *
 * Realizacja: feed iCal (RFC 5545). Kalendarz klienta subskrybuje adres i sam
 * odpytuje o zmiany — synchronizacja idzie wyłącznie z ELEVATE na zewnątrz,
 * nic nie wraca. Zakres wydarzeń jest zawężony do widoczności roli.
 */

/** Escapowanie wg RFC 5545 — przecinek, średnik, odwrotny ukośnik i nowa linia. */
function escapeText(value: string): string {
  return value
    .replace(/\\/g, "\\\\")
    .replace(/;/g, "\\;")
    .replace(/,/g, "\\,")
    .replace(/\r?\n/g, "\\n");
}

/** Data w formacie UTC bez separatorów: 20260907T104500Z */
function toIcsDateTime(date: Date): string {
  return `${date.toISOString().replace(/[-:]/g, "").slice(0, 15)}Z`;
}

/** Data całodniowa: 20260907 */
function toIcsDate(date: Date): string {
  return date.toISOString().slice(0, 10).replace(/-/g, "");
}

/** Linie dłuższe niż 75 oktetów muszą być łamane spacją kontynuacji. */
function fold(line: string): string {
  if (line.length <= 75) return line;
  const chunks: string[] = [line.slice(0, 75)];
  let rest = line.slice(75);
  while (rest.length > 74) {
    chunks.push(` ${rest.slice(0, 74)}`);
    rest = rest.slice(74);
  }
  if (rest) chunks.push(` ${rest}`);
  return chunks.join("\r\n");
}

/** Spotkania i calle z przeszlosci trzymamy w kalendarzu przez kwartal — starsze tylko zasmiecaja feed. */
export const SCHEDULED_HISTORY_DAYS = 90;

export type ScheduledTaskEvent = {
  id: string;
  summary: string;
  description: string;
  location: string | null;
  start: Date;
  end: Date;
  allDay: boolean;
};

/**
 * Spotkania i calle, w ktorych uzytkownik bierze udzial (wykonawca albo wspolpracownik).
 * Celowo nie "wszystko, co widzi" — kalendarz Administratora nie ma byc kalendarzem calej firmy.
 * Wspolne dla feedu iCal i synchronizacji z Google.
 */
export async function collectScheduledTasks(
  userId: string,
  /** Tylko te zadania — przy wypychaniu pojedynczej zmiany do Google. */
  options: { taskIds?: string[] } = {},
): Promise<ScheduledTaskEvent[]> {
  const since = new Date(Date.now() - SCHEDULED_HISTORY_DAYS * 86_400_000);
  const tasks = await prisma.task.findMany({
    where: {
      ...(options.taskIds ? { id: { in: options.taskIds } } : {}),
      kind: { in: ["MEETING", "CALL"] },
      dueDate: { gte: since },
      OR: [{ assigneeId: userId }, { collaborators: { some: { userId } } }],
    },
    select: {
      id: true,
      code: true,
      title: true,
      kind: true,
      status: true,
      startAt: true,
      dueDate: true,
      hasTime: true,
      location: true,
      description: true,
      project: { select: { code: true, name: true } },
      client: { select: { name: true } },
      opportunity: { select: { title: true } },
      contact: { select: { fullName: true, phone: true, email: true } },
      assignee: { select: { fullName: true } },
    },
  });

  const base = process.env.AUTH_URL ?? "http://localhost:3002";
  return tasks.map((t) => {
    const end = t.dueDate!; // spotkanie i call zawsze maja date (CHECK w bazie)
    let start = t.startAt ?? end;
    // Call bez godziny konca — blok domyslnej dlugosci, zeby bylo go widac w siatce dnia.
    if (t.hasTime && start.getTime() === end.getTime()) {
      start = new Date(end.getTime() - DEFAULT_DURATION_MIN[t.kind as TaskKind] * 60_000);
    }
    const context = t.project ? `${t.project.code} — ${t.project.name}` : (t.client?.name ?? "");
    const contact = t.contact
      ? [`Z kim: ${t.contact.fullName}`, t.contact.phone, t.contact.email].filter(Boolean).join(" · ")
      : null;
    return {
      id: t.id,
      summary: `${t.status === "DONE" ? "✓ " : ""}${t.kind === "CALL" ? "Call" : "Spotkanie"}: ${t.title}`,
      description: [
        [context, t.opportunity ? `szansa: ${t.opportunity.title}` : null].filter(Boolean).join(" · "),
        contact,
        t.assignee ? `Prowadzi: ${t.assignee.fullName}` : null,
        t.description,
        `${t.code}: ${base}/tasks/${t.id}`,
      ]
        .filter(Boolean)
        .join("\n"),
      location: t.location,
      start,
      end,
      allDay: !t.hasTime,
    };
  });
}

export async function buildCalendar(userId: string, role: Role): Promise<string> {
  const scope = projectScopeWhere(role, userId);
  const now = new Date();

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
    // Terminy projektow — jeden wpis calodniowy na projekt z data konca.
    prisma.project.findMany({
      where: { ...scope, status: { not: "CLOSED" }, endDate: { not: null } },
      select: { id: true, code: true, name: true, endDate: true },
    }),
    collectScheduledTasks(userId),
  ]);

  const lines: string[] = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//AdviseYou//ELEVATE OS//PL",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    "X-WR-CALNAME:ELEVATE OS",
    "X-WR-TIMEZONE:Europe/Warsaw",
  ];

  function pushEvent(params: {
    uid: string;
    date: Date;
    /** Koniec; bez niego — jeden dzien albo godzina od poczatku. */
    end?: Date;
    summary: string;
    description: string;
    location?: string | null;
    allDay: boolean;
  }) {
    lines.push("BEGIN:VEVENT");
    lines.push(`UID:${params.uid}@elevate.adviseyou.pl`);
    lines.push(`DTSTAMP:${toIcsDateTime(now)}`);
    if (params.allDay) {
      // DTEND przy wydarzeniu calodniowym jest wylaczny — dzien po ostatnim dniu.
      const next = new Date((params.end ?? params.date).getTime() + 86_400_000);
      lines.push(`DTSTART;VALUE=DATE:${toIcsDate(params.date)}`);
      lines.push(`DTEND;VALUE=DATE:${toIcsDate(next)}`);
    } else {
      const end = params.end ?? new Date(params.date.getTime() + 3_600_000);
      lines.push(`DTSTART:${toIcsDateTime(params.date)}`);
      lines.push(`DTEND:${toIcsDateTime(end)}`);
    }
    lines.push(fold(`SUMMARY:${escapeText(params.summary)}`));
    lines.push(fold(`DESCRIPTION:${escapeText(params.description)}`));
    if (params.location) lines.push(fold(`LOCATION:${escapeText(params.location)}`));
    lines.push("END:VEVENT");
  }

  for (const m of milestones) {
    pushEvent({
      uid: `milestone-${m.id}`,
      date: m.dueDate,
      allDay: true,
      summary: `${m.completedAt ? "✓ " : ""}Kamień milowy: ${m.name}`,
      description: `${m.project.code} — ${m.project.name}${m.description ? `\n${m.description}` : ""}`,
    });
  }

  for (const note of meetings) {
    const context = note.project
      ? `${note.project.code} — ${note.project.name}`
      : (note.client?.name ?? "spotkanie");
    pushEvent({
      uid: `meeting-${note.id}`,
      date: note.meetingDate,
      allDay: false,
      summary: `Spotkanie: ${note.title}`,
      description: [context, note.attendees ? `Uczestnicy: ${note.attendees}` : null, note.content]
        .filter(Boolean)
        .join("\n"),
    });
  }

  for (const project of deadlines) {
    pushEvent({
      uid: `deadline-${project.id}`,
      date: project.endDate!,
      allDay: true,
      summary: `Termin projektu: ${project.code}`,
      description: project.name,
    });
  }

  for (const event of scheduled) {
    pushEvent({
      uid: `task-${event.id}`,
      date: event.start,
      end: event.end,
      allDay: event.allDay,
      summary: event.summary,
      description: event.description,
      location: event.location,
    });
  }

  lines.push("END:VCALENDAR");
  // RFC 5545 wymaga CRLF.
  return lines.join("\r\n");
}
