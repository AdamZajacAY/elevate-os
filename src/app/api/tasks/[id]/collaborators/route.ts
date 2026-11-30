import { prisma } from "@/lib/prisma";
import { withAuth, parseBody, ok, fail } from "@/server/api";
import { taskCollaboratorSchema } from "@/server/validators/schemas";
import { TASK_ACCESS_SELECT, canViewTask, taskPermissions } from "@/server/access";
import { activeUserIds, notifyTaskPeople } from "@/server/services/tasks";
import { audit } from "@/server/services/audit";

type Ctx = { params: Promise<{ id: string }> };

/** Dolozenie wspolpracownika do zadania. */
export const POST = withAuth<Ctx>("tasks", async (user, req, ctx) => {
  const { id } = await ctx.params;
  const task = await prisma.task.findUnique({ where: { id }, select: TASK_ACCESS_SELECT });
  if (!task || !(await canViewTask(user.id, user.role, id))) {
    return fail(404, "Zadanie nie istnieje");
  }
  if (!taskPermissions(user.id, user.role, task).canManageCollaborators) {
    return fail(403, "Współpracowników dodaje wykonawca, autor zadania albo Administrator");
  }

  const { userId } = await parseBody(req, taskCollaboratorSchema);
  if (userId === task.assigneeId) return fail(409, "Ta osoba jest wykonawcą zadania");
  if (task.collaborators.some((c) => c.userId === userId)) {
    return fail(409, "Ta osoba już współpracuje przy zadaniu");
  }
  if (!(await activeUserIds([userId])).has(userId)) {
    return fail(422, "Współpracownik musi być aktywnym użytkownikiem");
  }

  await prisma.taskCollaborator.create({ data: { taskId: id, userId } });
  await notifyTaskPeople({ task, actorId: user.id, collaboratorIds: [userId] });
  await audit(user.id, "CREATE", "taskCollaborator", id, { userId });
  return ok({ taskId: id, userId }, 201);
});
