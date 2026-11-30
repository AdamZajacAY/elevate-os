import { prisma } from "@/lib/prisma";
import { withAuth, parseBody, ok, fail } from "@/server/api";
import { taskUpdateSchema } from "@/server/validators/schemas";
import { TASK_ACCESS_SELECT, canViewTask, taskPermissions } from "@/server/access";
import { refreshRag } from "@/server/services/rag";
import { activeUserIds, notifyTaskPeople } from "@/server/services/tasks";
import { audit } from "@/server/services/audit";

type Ctx = { params: Promise<{ id: string }> };

export const PATCH = withAuth<Ctx>("tasks", async (user, req, ctx) => {
  const { id } = await ctx.params;
  const task = await prisma.task.findUnique({ where: { id }, select: TASK_ACCESS_SELECT });
  // Cudze zadanie ma wygladac jak nieistniejace — 403 zdradzaloby, ze id jest prawdziwe.
  if (!task || !(await canViewTask(user.id, user.role, id))) {
    return fail(404, "Zadanie nie istnieje");
  }

  const perm = taskPermissions(user.id, user.role, task);
  if (!perm.canWrite) return fail(403, "Brak uprawnien do zapisu zadania");

  const data = await parseBody(req, taskUpdateSchema);
  const crm = task.projectId === null;

  if (crm && (data.expertId || data.stageId)) {
    return fail(422, "Zadanie sprzedażowe nie ma etapu projektu ani eksperta zewnętrznego");
  }

  const reassigning = data.assigneeId !== undefined && data.assigneeId !== task.assigneeId;
  if (reassigning) {
    if (!perm.canReassign) {
      return fail(
        403,
        crm
          ? "Wykonawcę zadania sprzedażowego zmienia Administrator"
          : "Wykonawcę zmienia opiekun projektu albo obecny wykonawca",
      );
    }
    if (crm && data.assigneeId === null) {
      return fail(422, "Zadanie sprzedażowe musi mieć wykonawcę");
    }
    if (data.assigneeId) {
      const active = await activeUserIds([data.assigneeId]);
      if (!active.has(data.assigneeId)) return fail(422, "Wykonawca musi być aktywnym użytkownikiem");
    }
  }

  const completedAt =
    data.status === "DONE" ? task.completedAt ?? new Date() : data.status ? null : task.completedAt;

  const updated = await prisma.$transaction(async (tx) => {
    // Nowy wykonawca przestaje byc wspolpracownikiem — jedna osoba, jedna rola.
    if (reassigning && data.assigneeId) {
      await tx.taskCollaborator.deleteMany({ where: { taskId: id, userId: data.assigneeId } });
    }
    return tx.task.update({ where: { id }, data: { ...data, completedAt } });
  });

  if (task.projectId) await refreshRag(task.projectId);
  if (reassigning) {
    await notifyTaskPeople({ task, actorId: user.id, assigneeId: data.assigneeId });
  }
  await audit(user.id, "UPDATE", "task", id, data);
  return ok(updated);
});

export const DELETE = withAuth<Ctx>("tasks", async (user, _req, ctx) => {
  const { id } = await ctx.params;
  const task = await prisma.task.findUnique({ where: { id }, select: TASK_ACCESS_SELECT });
  if (!task || !(await canViewTask(user.id, user.role, id))) {
    return fail(404, "Zadanie nie istnieje");
  }
  if (!taskPermissions(user.id, user.role, task).canDelete) {
    return fail(
      403,
      task.projectId
        ? "Usuwać może Administrator albo opiekun projektu"
        : "Usuwać może Administrator albo autor zadania",
    );
  }

  await prisma.task.delete({ where: { id } });
  if (task.projectId) await refreshRag(task.projectId);
  await audit(user.id, "DELETE", "task", id);
  return ok({ deleted: true });
});
