import { prisma } from "@/lib/prisma";
import { notify } from "@/server/services/notifications";
import { isAdmin } from "@/lib/rbac";
import type { Role } from "@/lib/domain";
import {
  defaultCrmAssignee,
  isScheduledKind,
  selfServiceCrmAssignees,
  taskKindNoun,
  timingError,
  type CrmOwners,
} from "@/lib/tasks";
import { dayKey } from "@/lib/format";

/** Ktore z podanych kont istnieja i sa aktywne — nieaktywnemu nie przypisuje sie pracy. */
export async function activeUserIds(ids: (string | null | undefined)[]): Promise<Set<string>> {
  const wanted = [...new Set(ids.filter((id): id is string => !!id))];
  if (wanted.length === 0) return new Set();
  const users = await prisma.user.findMany({
    where: { id: { in: wanted }, isActive: true },
    select: { id: true },
  });
  return new Set(users.map((u) => u.id));
}

export type CrmContext = {
  clientId: string;
  opportunityId: string | null;
  owners: CrmOwners;
};

/**
 * Kontekst zadania sprzedazowego. Przy szansie klient wynika z szansy — podany
 * osobno musi sie zgadzac, inaczej zadanie wisialoby przy dwoch roznych firmach.
 */
export async function resolveCrmContext(
  clientId: string | null | undefined,
  opportunityId: string | null | undefined,
): Promise<CrmContext | { status: number; error: string }> {
  if (opportunityId) {
    const opp = await prisma.opportunity.findUnique({
      where: { id: opportunityId },
      select: {
        clientId: true,
        ownerId: true,
        client: { select: { ownerId: true, anonymizedAt: true } },
      },
    });
    if (!opp) return { status: 422, error: "Wskazana szansa nie istnieje" };
    if (clientId && clientId !== opp.clientId) {
      return { status: 422, error: "Szansa należy do innego klienta" };
    }
    if (opp.client.anonymizedAt) {
      return { status: 409, error: "Klient został zanonimizowany — nie zakłada się nowych zadań" };
    }
    return {
      clientId: opp.clientId,
      opportunityId,
      owners: { opportunityOwnerId: opp.ownerId, clientOwnerId: opp.client.ownerId },
    };
  }

  const client = await prisma.client.findUnique({
    where: { id: clientId ?? "" },
    select: { id: true, ownerId: true, anonymizedAt: true },
  });
  if (!client) return { status: 422, error: "Wskazany klient nie istnieje" };
  if (client.anonymizedAt) {
    return { status: 409, error: "Klient został zanonimizowany — nie zakłada się nowych zadań" };
  }
  return { clientId: client.id, opportunityId: null, owners: { clientOwnerId: client.ownerId } };
}

/**
 * Wykonawca nowego zadania sprzedazowego.
 *  - nie wskazany (`undefined`) — automatycznie: opiekun szansy, opiekun klienta, autor;
 *  - wskazany — Administrator dowolnego aktywnego, pozostali siebie albo opiekuna;
 *  - jawny `null` — odmowa: zadanie CRM zawsze ma kogos, u kogo wisi w "Moich zadaniach".
 */
export async function resolveCrmAssignee(
  actor: { id: string; role: Role },
  owners: CrmOwners,
  requested: string | null | undefined,
): Promise<{ assigneeId: string } | { status: number; error: string }> {
  const active = await activeUserIds([owners.opportunityOwnerId, owners.clientOwnerId]);
  const isActive = (id: string) => active.has(id);

  if (requested === undefined) return { assigneeId: defaultCrmAssignee(owners, actor.id, isActive) };
  if (requested === null) return { status: 422, error: "Zadanie sprzedażowe musi mieć wykonawcę" };
  if (
    !isAdmin(actor.role) &&
    !selfServiceCrmAssignees(owners, actor.id, isActive).includes(requested)
  ) {
    return { status: 403, error: "Innego wykonawcę niż Ty albo opiekun wskazuje Administrator" };
  }
  return { assigneeId: requested };
}

/**
 * Powiadomienia o przypisaniu (rodzaj PRZYPISANIE) — do wykonawcy i dolozonych
 * wspolpracownikow, z pominieciem osoby, ktora sama to zrobila.
 */
export async function notifyTaskPeople(params: {
  task: { id: string; code: string; title: string; kind?: string };
  actorId: string;
  assigneeId?: string | null;
  collaboratorIds?: string[];
}): Promise<void> {
  const link = `/tasks/${params.task.id}`;
  const kind = params.task.kind ?? "TASK";
  const noun = taskKindNoun(kind);
  // "Nowe zadanie", "Nowe spotkanie", "Nowy call" — rodzaj gramatyczny idzie za rodzajem pozycji.
  const fresh = kind === "CALL" ? "Nowy" : "Nowe";
  if (params.assigneeId && params.assigneeId !== params.actorId) {
    await notify({
      userId: params.assigneeId,
      kind: "PRZYPISANIE",
      title: `${fresh} ${noun}: ${params.task.code}`,
      body: params.task.title,
      link,
    });
  }
  for (const userId of params.collaboratorIds ?? []) {
    if (userId === params.actorId) continue;
    await notify({
      userId,
      kind: "PRZYPISANIE",
      title: `${kind === "TASK" ? "Współpraca przy zadaniu" : `Udział: ${noun}`}: ${params.task.code}`,
      body: params.task.title,
      link,
    });
  }
}

/**
 * Etap musi nalezec do projektu zadania. Bez tego sprawdzenia id etapu z innego
 * projektu przypinalo zadanie do cudzego harmonogramu.
 */
export async function checkTaskStage(
  stageId: string,
  projectId: string | null,
): Promise<{ status: number; error: string } | null> {
  const stage = await prisma.projectStage.findUnique({
    where: { id: stageId },
    select: { projectId: true },
  });
  if (!stage || stage.projectId !== projectId) {
    return { status: 422, error: "Etap nie należy do projektu tego zadania" };
  }
  return null;
}

// ── Termin od-do, spotkania i calle ─────────────────────────────────────────

/**
 * Data bez godziny: polnoc UTC dnia, ktory wypada w strefie firmy.
 * Tak samo zapisuje sie dzis wartosc z pola daty ("2026-12-01" → 2026-12-01T00:00Z),
 * a wartosc z godzina sprowadzona do dnia nie przeskakuje na dzien obok.
 */
function toDateOnly(value: Date): Date {
  return new Date(dayKey(value));
}

export type TimingInput = {
  kind: string;
  hasTime: boolean;
  startAt: Date | null;
  dueDate: Date | null;
};

/**
 * Normalizuje termin i sprawdza jego spojnosc. Bez godzin obie daty sprowadza do dnia —
 * inaczej odznaczenie "konkretne godziny" zostawialoby ukryte godziny w danych.
 */
export function resolveTiming(
  input: TimingInput,
): { startAt: Date | null; dueDate: Date | null } | { status: number; error: string } {
  const startAt = input.startAt && !input.hasTime ? toDateOnly(input.startAt) : input.startAt;
  const dueDate = input.dueDate && !input.hasTime ? toDateOnly(input.dueDate) : input.dueDate;
  const error = timingError({ kind: input.kind, startAt, dueDate });
  if (error) return { status: 422, error };
  return { startAt, dueDate };
}

/**
 * Osoba kontaktowa musi byc kontaktem tego samego klienta i nie moze byc zanonimizowana.
 * Zadanie projektowe nie ma osoby kontaktowej — kontakty sa w CRM.
 */
export async function checkTaskContact(
  contactId: string,
  clientId: string | null,
): Promise<{ status: number; error: string } | null> {
  if (!clientId) {
    return { status: 422, error: "Osobę kontaktową wskazuje się przy zadaniu sprzedażowym (klient z CRM)" };
  }
  const contact = await prisma.clientContact.findUnique({
    where: { id: contactId },
    select: { clientId: true, anonymizedAt: true },
  });
  if (!contact || contact.clientId !== clientId) {
    return { status: 422, error: "Osoba kontaktowa nie należy do tego klienta" };
  }
  if (contact.anonymizedAt) {
    return { status: 422, error: "Dane tej osoby kontaktowej zostały zanonimizowane" };
  }
  return null;
}

/**
 * Odbyte spotkanie albo call z klientem to kontakt — przesuwa "ostatni kontakt",
 * tak jak notatka ze spotkania. Tylko do przodu: zalogowanie starej rozmowy nie cofa daty.
 * Spotkanie odhaczone przed czasem liczy sie od chwili odhaczenia.
 */
export async function recordClientContact(params: {
  clientId: string | null;
  kind: string;
  startAt: Date | null;
  dueDate: Date | null;
}): Promise<void> {
  if (!params.clientId || !isScheduledKind(params.kind)) return;
  const now = new Date();
  const planned = params.startAt ?? params.dueDate ?? now;
  const when = planned.getTime() > now.getTime() ? now : planned;
  await prisma.client.updateMany({
    where: {
      id: params.clientId,
      anonymizedAt: null,
      OR: [{ lastContactAt: null }, { lastContactAt: { lt: when } }],
    },
    data: { lastContactAt: when },
  });
}

