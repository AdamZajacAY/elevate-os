import { prisma } from "@/lib/prisma";
import { withAuth, parseBody, ok, fail } from "@/server/api";
import { noteItemConvertSchema } from "@/server/validators/schemas";
import { nextCode } from "@/server/services/counter";
import { refreshRag } from "@/server/services/rag";
import { audit } from "@/server/services/audit";
import { canManageTasksIn } from "@/server/access";
import { canManageClient } from "@/lib/rbac";
import {
  activeUserIds,
  notifyTaskPeople,
  resolveCrmAssignee,
  resolveCrmContext,
} from "@/server/services/tasks";

type Ctx = { params: Promise<{ id: string }> };

/**
 * Konwersja punktu notatki na zadanie jednym klikniecim (spec 03) —
 * "bez opuszczania widoku notatki".
 */
export const POST = withAuth<Ctx>("tasks", async (user, req, ctx) => {
  const { id } = await ctx.params;

  const item = await prisma.meetingNoteItem.findUnique({
    where: { id },
    include: { note: { select: { projectId: true, clientId: true, title: true } } },
  });
  if (!item) return fail(404, "Punkt notatki nie istnieje");
  if (item.taskId) return fail(409, "Ten punkt został już zamieniony na zadanie");

  const data = await parseBody(req, noteItemConvertSchema);

  // Notatka klienta nie ma projektu — punkt trafia wtedy do wskazanego projektu
  // albo, bez wskazania, jako zadanie sprzedazowe na karte tego klienta.
  const projectId = data.projectId ?? item.note.projectId;
  let context: { projectId: string | null; clientId: string | null };
  let assigneeId: string | null;

  if (projectId) {
    if (!(await canManageTasksIn(user.id, user.role, projectId))) {
      return fail(403, "Brak uprawnien do zakladania zadan w tym projekcie");
    }
    context = { projectId, clientId: null };
    assigneeId = data.assigneeId ?? null;
    if (assigneeId && !(await activeUserIds([assigneeId])).has(assigneeId)) {
      return fail(422, "Wykonawca musi być aktywnym użytkownikiem");
    }
  } else {
    if (!item.note.clientId) return fail(422, "Wskaż projekt, do którego ma trafić zadanie");
    const crm = await resolveCrmContext(item.note.clientId, null);
    if ("error" in crm) return fail(crm.status, crm.error);
    // Zadanie ogolne przy kliencie — jak przy zakladaniu z karty klienta.
    if (!canManageClient(user.role, user.id, { ownerId: crm.owners.clientOwnerId ?? null })) {
      return fail(403, "Zadania sprzedażowe przy tym kliencie zakłada jego opiekun, Partner albo Administrator");
    }
    // Puste pole "osoba odpowiedzialna" = automatycznie (opiekun klienta albo autor).
    const resolved = await resolveCrmAssignee(user, crm.owners, data.assigneeId ?? undefined);
    if ("error" in resolved) return fail(resolved.status, resolved.error);
    context = { projectId: null, clientId: crm.clientId };
    assigneeId = resolved.assigneeId;
  }

  const code = await nextCode("ZAD");
  const task = await prisma.$transaction(async (tx) => {
    const created = await tx.task.create({
      data: {
        code,
        ...context,
        createdById: user.id,
        // Punkt notatki bywa dluzszy niz tytul zadania — nadmiar ladują w opisie,
        // zeby nic z ustalenia nie zginelo.
        title: item.content.length > 120 ? `${item.content.slice(0, 117)}…` : item.content,
        description:
          item.content.length > 120
            ? `Z notatki „${item.note.title}”:\n\n${item.content}`
            : `Z notatki „${item.note.title}”`,
        priority: data.priority,
        assigneeId,
        dueDate: data.dueDate,
      },
    });
    await tx.meetingNoteItem.update({ where: { id }, data: { taskId: created.id } });
    return created;
  });

  if (context.projectId) await refreshRag(context.projectId);
  await notifyTaskPeople({ task, actorId: user.id, assigneeId });

  await audit(user.id, "CONVERT", "meetingNoteItem", id, { taskId: task.id, code });
  return ok(task, 201);
});
