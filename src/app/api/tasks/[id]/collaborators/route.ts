import { prisma } from "@/lib/prisma";
import { withAuth, parseBody, ok, fail } from "@/server/api";
import { taskCollaboratorSchema } from "@/server/validators/schemas";
import { TASK_ACCESS_SELECT, canViewTask, taskPermissions } from "@/server/access";
import { activeUserIds, notifyTaskPeople } from "@/server/services/tasks";
import { audit } from "@/server/services/audit";
import { followingOccurrences } from "@/server/services/taskSeries";
import { queueGooglePush } from "@/server/services/googleCalendar";
import { isScheduledKind } from "@/lib/tasks";

type Ctx = { params: Promise<{ id: string }> };

/**
 * Dolozenie wspolpracownika do zadania. Przy serii `?scope=following` dokłada
 * osobe takze do kolejnych niezamknietych wystapien (np. nowa osoba na cotygodniowym callu).
 */
export const POST = withAuth<Ctx>("tasks", async (user, req, ctx) => {
  const { id } = await ctx.params;
  const following = new URL(req.url).searchParams.get("scope") === "following";
  const task = await prisma.task.findUnique({
    where: { id },
    select: { ...TASK_ACCESS_SELECT, seriesId: true, dueDate: true },
  });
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

  // Kolejne wystapienia, w ktorych ta osoba nie jest jeszcze ani wykonawca, ani wspolpracownikiem.
  const later = following && task.seriesId ? await followingOccurrences(task) : [];
  const alsoIds = later
    .filter(
      (occ) =>
        occ.assigneeId !== userId &&
        !occ.collaborators.some((c) => c.userId === userId) &&
        taskPermissions(user.id, user.role, occ).canManageCollaborators,
    )
    .map((occ) => occ.id);

  await prisma.$transaction([
    prisma.taskCollaborator.create({ data: { taskId: id, userId } }),
    ...(alsoIds.length > 0
      ? [prisma.taskCollaborator.createMany({ data: alsoIds.map((taskId) => ({ taskId, userId })) })]
      : []),
    // Zmiana "tylko tu" robi z wystapienia wyjatek — kolejne nie dziedzicza tej osoby.
    ...(task.seriesId && !following
      ? [prisma.task.update({ where: { id }, data: { seriesException: true } })]
      : []),
  ]);
  await notifyTaskPeople({ task, actorId: user.id, collaboratorIds: [userId] });
  if (isScheduledKind(task.kind)) queueGooglePush([id, ...alsoIds]);
  await audit(user.id, "CREATE", "taskCollaborator", id, {
    userId,
    ...(following ? { scope: "following", following: alsoIds.length } : {}),
  });
  return ok({ taskId: id, userId, following: alsoIds.length }, 201);
});
