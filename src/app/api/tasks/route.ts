import { prisma } from "@/lib/prisma";
import { withAuth, parseBody, ok, fail } from "@/server/api";
import { taskCreateSchema } from "@/server/validators/schemas";
import { canRead, taskScopeWhere } from "@/lib/rbac";
import { canManageTasksIn } from "@/server/access";
import { nextCode } from "@/server/services/counter";
import { refreshRag } from "@/server/services/rag";
import {
  activeUserIds,
  notifyTaskPeople,
  resolveCrmAssignee,
  resolveCrmContext,
} from "@/server/services/tasks";
import { audit } from "@/server/services/audit";

export const GET = withAuth("tasks", async (user, req) => {
  const url = new URL(req.url);
  const projectId = url.searchParams.get("projectId");
  const clientId = url.searchParams.get("clientId");
  const opportunityId = url.searchParams.get("opportunityId");
  const status = url.searchParams.get("status");
  const mine = url.searchParams.get("mine") === "1";

  const tasks = await prisma.task.findMany({
    where: {
      AND: [
        taskScopeWhere(user.role, user.id),
        projectId ? { projectId } : {},
        clientId ? { clientId } : {},
        opportunityId ? { opportunityId } : {},
        status ? { status } : {},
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
      assignee: { select: { id: true, fullName: true } },
      expert: { select: { id: true, fullName: true } },
      collaborators: { select: { user: { select: { id: true, fullName: true } } } },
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
    // Zadanie sprzedazowe — zaklada je ten, kto widzi CRM.
    if (!canRead(user.role, "crm")) {
      return fail(403, "Zadania sprzedażowe zakłada Administrator albo Partner");
    }
    if (data.expertId || data.stageId) {
      return fail(422, "Zadanie sprzedażowe nie ma etapu projektu ani eksperta zewnętrznego");
    }
    const crm = await resolveCrmContext(data.clientId, data.opportunityId);
    if ("error" in crm) return fail(crm.status, crm.error);
    context = { projectId: null, clientId: crm.clientId, opportunityId: crm.opportunityId };

    // Automatycznie: opiekun szansy, opiekun klienta, a bez nich — autor.
    const resolved = await resolveCrmAssignee(user, crm.owners, data.assigneeId);
    if ("error" in resolved) return fail(resolved.status, resolved.error);
    assigneeId = resolved.assigneeId;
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
  const task = await prisma.task.create({
    data: {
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
      dueDate: data.dueDate,
      completedAt: data.status === "DONE" ? new Date() : null,
      collaborators: { create: collaboratorIds.map((userId) => ({ userId })) },
    },
  });

  if (context.projectId) await refreshRag(context.projectId);
  await notifyTaskPeople({ task, actorId: user.id, assigneeId, collaboratorIds });
  await audit(user.id, "CREATE", "task", task.id, {
    code,
    ...(context.clientId ? { clientId: context.clientId, opportunityId: context.opportunityId } : {}),
  });
  return ok(task, 201);
});
