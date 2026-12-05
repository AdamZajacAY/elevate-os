import { prisma } from "@/lib/prisma";
import { withAuth, ok, fail } from "@/server/api";
import { TASK_ACCESS_SELECT, canViewTask, taskPermissions } from "@/server/access";
import { refreshRag } from "@/server/services/rag";
import { endSeriesAfter } from "@/server/services/taskSeries";
import { queueGooglePush } from "@/server/services/googleCalendar";
import { isScheduledKind } from "@/lib/tasks";
import { audit } from "@/server/services/audit";

type Ctx = { params: Promise<{ id: string }> };

/**
 * Konczy powtarzanie po tym wystapieniu: to zostaje, pozniejsze niezamkniete
 * wystapienia znikaja, a nowe juz nie powstaja. Prawo jak do usuwania zadania —
 * konczenie serii usuwa zadania.
 */
export const DELETE = withAuth<Ctx>("tasks", async (user, _req, ctx) => {
  const { id } = await ctx.params;
  const task = await prisma.task.findUnique({
    where: { id },
    select: { ...TASK_ACCESS_SELECT, seriesId: true, dueDate: true, series: { select: { endedAt: true } } },
  });
  if (!task || !(await canViewTask(user.id, user.role, id))) {
    return fail(404, "Zadanie nie istnieje");
  }
  if (!task.seriesId) return fail(422, "To zadanie się nie powtarza");
  if (!taskPermissions(user.id, user.role, task).canDelete) {
    return fail(
      403,
      task.projectId
        ? "Powtarzanie kończy Administrator albo opiekun projektu"
        : "Powtarzanie kończy Administrator albo autor zadania",
    );
  }

  const { deletedIds, people } = await endSeriesAfter({
    id,
    seriesId: task.seriesId,
    dueDate: task.dueDate,
  });
  if (task.projectId && deletedIds.length > 0) await refreshRag(task.projectId);
  if (isScheduledKind(task.kind)) queueGooglePush(deletedIds, people);
  await audit(user.id, "END", "taskSeries", task.seriesId, { afterTaskId: id, deleted: deletedIds.length });
  return ok({ ended: true, deleted: deletedIds.length });
});
