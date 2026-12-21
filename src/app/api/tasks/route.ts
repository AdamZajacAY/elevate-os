import { prisma } from "@/lib/prisma";
import { withAuth, parseBody, ok, fail } from "@/server/api";
import { taskCreateSchema } from "@/server/validators/schemas";
import { canRead, canManageClient, hasFullCrm, taskScopeWhere } from "@/lib/rbac";
import { canManageTasksIn } from "@/server/access";
import { nextCode } from "@/server/services/counter";
import { refreshRag } from "@/server/services/rag";
import {
  activeUserIds,
  checkTaskContact,
  checkTaskStage,
  notifyTaskPeople,
  recordClientContact,
  resolveCrmAssignee,
  resolveCrmContext,
  resolveTiming,
} from "@/server/services/tasks";
import { audit } from "@/server/services/audit";
import { extendSeries, recurrenceError, seriesCreateData } from "@/server/services/taskSeries";
import { queueGooglePush } from "@/server/services/googleCalendar";
import { occurrenceDay } from "@/lib/recurrence";
import { isScheduledKind, type CrmOwners } from "@/lib/tasks";

export const GET = withAuth("tasks", async (user, req) => {
  const url = new URL(req.url);
  const projectId = url.searchParams.get("projectId");
  const clientId = url.searchParams.get("clientId");
  const opportunityId = url.searchParams.get("opportunityId");
  const status = url.searchParams.get("status");
  const kind = url.searchParams.get("kind");
  const mine = url.searchParams.get("mine") === "1";

  const tasks = await prisma.task.findMany({
    where: {
      AND: [
        taskScopeWhere(user.role, user.id),
        projectId ? { projectId } : {},
        clientId ? { clientId } : {},
        opportunityId ? { opportunityId } : {},
        status ? { status } : {},
        kind ? { kind } : {},
        // "Moje" = odpowiadam albo wspolpracuje — tak samo jak widok "Moje zadania".
        mine
          ? { OR: [{ assigneeId: user.id }, { collaborators: { some: { userId: user.id } } }] }
          : {},
      ],
    },
    include: {
      project: { select: { id: true, code: true, name: true, phase: true } },
      client: { select: { id: true, name: true } },
      opportunity: { select: { id: true, title: true } },
      contact: { select: { id: true, fullName: true } },
      assignee: { select: { id: true, fullName: true } },
      expert: { select: { id: true, fullName: true } },
      collaborators: { select: { user: { select: { id: true, fullName: true } } } },
      series: { select: { frequency: true, interval: true, weekdays: true, until: true, count: true } },
      _count: { select: { comments: true } },
    },
    orderBy: [{ dueDate: "asc" }, { position: "asc" }],
  });

  return ok(tasks);
});

export const POST = withAuth("tasks", async (user, req) => {
  const data = await parseBody(req, taskCreateSchema);

  let context: { projectId: string | null; clientId: string | null; opportunityId: string | null };
  let assigneeId: string | null;

  if (data.projectId) {
    // Samo istnienie projektu nie wystarcza: bez tego sprawdzenia konsultant
    // zakladal zadanie w cudzym projekcie i — przez `projectScopeWhere`, ktory
    // przyznaje odczyt wykonawcom zadan — zyskiwal tym samym dostep do calego projektu.
    if (!(await canManageTasksIn(user.id, user.role, data.projectId))) {
      return fail(403, "Brak uprawnien do zakladania zadan w tym projekcie");
    }
    context = { projectId: data.projectId, clientId: null, opportunityId: null };
    assigneeId = data.assigneeId ?? null;
  } else {
    // Zadanie sprzedazowe — zaklada je ten, kto prowadzi te sprzedaz.
    if (!canRead(user.role, "crm")) {
      return fail(403, "Zadania sprzedażowe zakłada osoba z dostępem do CRM");
    }
    if (data.expertId || data.stageId) {
      return fail(422, "Zadanie sprzedażowe nie ma etapu projektu ani eksperta zewnętrznego");
    }
    const crm = await resolveCrmContext(data.clientId, data.opportunityId);
    if ("error" in crm) return fail(crm.status, crm.error);
    if (!canCreateCrmTask(user, crm.owners, !!crm.opportunityId)) {
      return fail(403, "Zadania zakładasz przy swoich klientach i szansach");
    }
    context = { projectId: null, clientId: crm.clientId, opportunityId: crm.opportunityId };

    // Automatycznie: opiekun szansy, opiekun klienta, a bez nich — autor.
    const resolved = await resolveCrmAssignee(user, crm.owners, data.assigneeId);
    if ("error" in resolved) return fail(resolved.status, resolved.error);
    assigneeId = resolved.assigneeId;
  }

  // Termin: bez godzin liczy sie dzien; spotkanie i call musza miec date; od <= do.
  const timing = resolveTiming({
    kind: data.kind,
    hasTime: data.hasTime,
    startAt: data.startAt ?? null,
    dueDate: data.dueDate ?? null,
  });
  if ("error" in timing) return fail(timing.status, timing.error);

  // Powtarzanie liczy sie od dnia pierwszego wystapienia — bez terminu nie ma od czego.
  let series: ReturnType<typeof seriesCreateData> | null = null;
  if (data.recurrence) {
    if (!timing.dueDate) return fail(422, "Powtarzanie wymaga terminu pierwszego wystąpienia");
    const anchorDay = occurrenceDay({ dueDate: timing.dueDate, hasTime: data.hasTime });
    const ruleError = recurrenceError(data.recurrence, anchorDay);
    if (ruleError) return fail(422, ruleError);
    series = seriesCreateData(data.recurrence, anchorDay);
  }

  if (data.stageId) {
    const stageError = await checkTaskStage(data.stageId, context.projectId);
    if (stageError) return fail(stageError.status, stageError.error);
  }

  if (data.contactId) {
    const contactError = await checkTaskContact(data.contactId, context.clientId);
    if (contactError) return fail(contactError.status, contactError.error);
  }

  // Wykonawca i wspolpracownicy musza byc aktywnymi kontami — inaczej zadanie
  // wisi u kogos, kto go nigdy nie zobaczy (a Prisma oddalaby 500 zamiast 422).
  const collaboratorIds = [...new Set(data.collaboratorIds ?? [])].filter((id) => id !== assigneeId);
  const active = await activeUserIds([assigneeId, ...collaboratorIds]);
  if (assigneeId && !active.has(assigneeId)) {
    return fail(422, "Wykonawca musi być aktywnym użytkownikiem");
  }
  if (collaboratorIds.some((id) => !active.has(id))) {
    return fail(422, "Współpracownik musi być aktywnym użytkownikiem");
  }

  const code = await nextCode("ZAD");
  const task = await prisma.$transaction(async (tx) => {
    const seriesRow = series ? await tx.taskSeries.create({ data: series, select: { id: true } }) : null;
    return tx.task.create({
      data: {
        seriesId: seriesRow?.id ?? null,
        code,
        ...context,
        createdById: user.id,
        title: data.title,
        description: data.description,
        status: data.status,
        priority: data.priority,
        assigneeId,
        expertId: data.expertId ?? null,
        stageId: data.stageId ?? null,
        estimatedHours: data.estimatedHours ?? null,
        kind: data.kind,
        hasTime: data.hasTime,
        startAt: timing.startAt,
        dueDate: timing.dueDate,
        location: data.location ?? null,
        contactId: data.contactId ?? null,
        completedAt: data.status === "DONE" ? new Date() : null,
        collaborators: { create: collaboratorIds.map((userId) => ({ userId })) },
      },
    });
  });

  // Kolejne wystapienia od razu, z wyprzedzeniem — pierwsze jest wlasnie zalozonym zadaniem.
  const generated = task.seriesId ? await extendSeries(task.seriesId) : [];
  if (isScheduledKind(task.kind)) queueGooglePush([task.id]);

  if (context.projectId) await refreshRag(context.projectId);
  // Zalogowany po fakcie call albo spotkanie ("juz sie odbylo") to kontakt z klientem.
  if (task.status === "DONE") {
    await recordClientContact({
      clientId: context.clientId,
      kind: task.kind,
      startAt: task.startAt,
      dueDate: task.dueDate,
    });
  }
  await notifyTaskPeople({ task, actorId: user.id, assigneeId, collaboratorIds });
  await audit(user.id, "CREATE", "task", task.id, {
    code,
    kind: task.kind,
    ...(context.clientId ? { clientId: context.clientId, opportunityId: context.opportunityId } : {}),
    ...(data.recurrence ? { recurrence: data.recurrence, seriesId: task.seriesId } : {}),
  });
  return ok({ ...task, generatedOccurrences: generated.length }, 201);
});

/**
 * Konsultant zaklada zadania sprzedazowe przy swoich klientach (zadanie ogolne
 * klienta) i przy szansach, ktore prowadzi albo ktore wisza przy jego kliencie.
 * Partner i Administrator — wszedzie.
 */
function canCreateCrmTask(
  user: { id: string; role: Parameters<typeof hasFullCrm>[0] },
  owners: CrmOwners,
  atOpportunity: boolean,
): boolean {
  if (hasFullCrm(user.role)) return true;
  if (canManageClient(user.role, user.id, { ownerId: owners.clientOwnerId ?? null })) return true;
  return atOpportunity && owners.opportunityOwnerId === user.id;
}
