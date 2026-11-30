import { prisma } from "@/lib/prisma";
import { withAuth, ok, fail } from "@/server/api";
import { TASK_ACCESS_SELECT, canViewTask, taskPermissions } from "@/server/access";
import { audit } from "@/server/services/audit";

type Ctx = { params: Promise<{ id: string; userId: string }> };

/** Odpiecie wspolpracownika. Kazdy moze tez sam zrezygnowac ze wspolpracy. */
export const DELETE = withAuth<Ctx>("tasks", async (user, _req, ctx) => {
  const { id, userId } = await ctx.params;
  const task = await prisma.task.findUnique({ where: { id }, select: TASK_ACCESS_SELECT });
  if (!task || !(await canViewTask(user.id, user.role, id))) {
    return fail(404, "Zadanie nie istnieje");
  }
  const leavingMyself = userId === user.id;
  if (!leavingMyself && !taskPermissions(user.id, user.role, task).canManageCollaborators) {
    return fail(403, "Współpracowników odpina wykonawca, autor zadania albo Administrator");
  }
  if (!task.collaborators.some((c) => c.userId === userId)) {
    return fail(404, "Ta osoba nie współpracuje przy zadaniu");
  }

  await prisma.taskCollaborator.delete({ where: { taskId_userId: { taskId: id, userId } } });
  await audit(user.id, "DELETE", "taskCollaborator", id, { userId });
  return ok({ deleted: true });
});
