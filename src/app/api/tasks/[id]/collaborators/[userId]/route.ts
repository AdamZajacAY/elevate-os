import { prisma } from "@/lib/prisma";
import { withAuth, ok, fail } from "@/server/api";
import { TASK_ACCESS_SELECT, canViewTask, taskPermissions } from "@/server/access";
import { audit } from "@/server/services/audit";
import { followingOccurrences } from "@/server/services/taskSeries";
import { queueGooglePush } from "@/server/services/googleCalendar";
import { isScheduledKind } from "@/lib/tasks";

type Ctx = { params: Promise<{ id: string; userId: string }> };

/**
 * Odpiecie wspolpracownika. Kazdy moze tez sam zrezygnowac ze wspolpracy.
 * Przy serii `?scope=following` takze z kolejnych niezamknietych wystapien.
 */
export const DELETE = withAuth<Ctx>("tasks", async (user, req, ctx) => {
  const { id, userId } = await ctx.params;
  const following = new URL(req.url).searchParams.get("scope") === "following";
  const task = await prisma.task.findUnique({
    where: { id },
    select: { ...TASK_ACCESS_SELECT, seriesId: true, dueDate: true },
  });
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

  const later = following && task.seriesId ? await followingOccurrences(task) : [];
  const alsoIds = later
    .filter(
      (occ) =>
        occ.collaborators.some((c) => c.userId === userId) &&
        (leavingMyself || taskPermissions(user.id, user.role, occ).canManageCollaborators),
    )
    .map((occ) => occ.id);

  await prisma.$transaction([
    prisma.taskCollaborator.deleteMany({ where: { taskId: { in: [id, ...alsoIds] }, userId } }),
    // Zmiana "tylko tu" robi z wystapienia wyjatek — kolejne zachowaja te osobe.
    ...(task.seriesId && !following
      ? [prisma.task.update({ where: { id }, data: { seriesException: true } })]
      : []),
  ]);
  if (isScheduledKind(task.kind)) queueGooglePush([id, ...alsoIds], [userId]);
  await audit(user.id, "DELETE", "taskCollaborator", id, {
    userId,
    ...(following ? { scope: "following", following: alsoIds.length } : {}),
  });
  return ok({ deleted: true, following: alsoIds.length });
});
