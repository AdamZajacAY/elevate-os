import { prisma } from "@/lib/prisma";
import { notify } from "@/server/services/notifications";
import { isAdmin } from "@/lib/rbac";
import type { Role } from "@/lib/domain";
import { defaultCrmAssignee, selfServiceCrmAssignees, type CrmOwners } from "@/lib/tasks";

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
  task: { id: string; code: string; title: string };
  actorId: string;
  assigneeId?: string | null;
  collaboratorIds?: string[];
}): Promise<void> {
  const link = `/tasks/${params.task.id}`;
  if (params.assigneeId && params.assigneeId !== params.actorId) {
    await notify({
      userId: params.assigneeId,
      kind: "PRZYPISANIE",
      title: `Nowe zadanie: ${params.task.code}`,
      body: params.task.title,
      link,
    });
  }
  for (const userId of params.collaboratorIds ?? []) {
    if (userId === params.actorId) continue;
    await notify({
      userId,
      kind: "PRZYPISANIE",
      title: `Współpraca przy zadaniu: ${params.task.code}`,
      body: params.task.title,
      link,
    });
  }
}
