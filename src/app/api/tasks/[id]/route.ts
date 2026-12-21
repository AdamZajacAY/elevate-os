import { prisma } from "@/lib/prisma";
import { withAuth, parseBody, ok, fail } from "@/server/api";
import { taskUpdateSchema } from "@/server/validators/schemas";
import { TASK_ACCESS_SELECT, canViewTask, taskPermissions } from "@/server/access";
import { refreshRag } from "@/server/services/rag";
import {
  activeUserIds,
  checkTaskContact,
  checkTaskStage,
  notifyTaskPeople,
  recordClientContact,
  resolveTiming,
} from "@/server/services/tasks";
import { endSeriesAfter, followingOccurrences, retimeOccurrence } from "@/server/services/taskSeries";
import { queueGooglePush } from "@/server/services/googleCalendar";
import { isScheduledKind } from "@/lib/tasks";
import { audit } from "@/server/services/audit";

type Ctx = { params: Promise<{ id: string }> };

/**
 * Zakres zmiany wystapienia serii: `?scope=following` = to i kolejne niezamkniete
 * wystapienia. Bez parametru — tylko to (wtedy wystapienie staje sie wyjatkiem).
 */
function scopeOf(req: Request): "one" | "following" {
  return new URL(req.url).searchParams.get("scope") === "following" ? "following" : "one";
}

/** Pola, ktore "to i kolejne" przenosi na pozniejsze wystapienia. Termin idzie osobno — przez godzine. */
const PROPAGATED_KEYS = [
  "title",
  "description",
  "priority",
  "assigneeId",
  "expertId",
  "stageId",
  "estimatedHours",
  "kind",
  "hasTime",
  "location",
  "contactId",
] as const;

/** Czy zapis cos zmienia — formularz wysyla wszystkie pola, takze nietkniete. */
function differs(next: unknown, prev: unknown): boolean {
  if (next instanceof Date || prev instanceof Date) {
    return (next instanceof Date ? next.getTime() : null) !== (prev instanceof Date ? prev.getTime() : null);
  }
  return (next ?? null) !== (prev ?? null);
}

function peopleOf(task: { assigneeId: string | null; collaborators: { userId: string }[] }): string[] {
  return [task.assigneeId, ...task.collaborators.map((c) => c.userId)].filter(
    (id): id is string => !!id,
  );
}

export const PATCH = withAuth<Ctx>("tasks", async (user, req, ctx) => {
  const { id } = await ctx.params;
  const scope = scopeOf(req);
  const task = await prisma.task.findUnique({
    where: { id },
    select: {
      ...TASK_ACCESS_SELECT,
      status: true,
      startAt: true,
      dueDate: true,
      hasTime: true,
      seriesId: true,
      description: true,
      priority: true,
      expertId: true,
      stageId: true,
      estimatedHours: true,
      location: true,
      contactId: true,
    },
  });
  // Cudze zadanie ma wygladac jak nieistniejace — 403 zdradzaloby, ze id jest prawdziwe.
  if (!task || !(await canViewTask(user.id, user.role, id))) {
    return fail(404, "Zadanie nie istnieje");
  }

  const perm = taskPermissions(user.id, user.role, task);
  if (!perm.canWrite) return fail(403, "Brak uprawnien do zapisu zadania");

  const data = await parseBody(req, taskUpdateSchema);
  const crm = task.projectId === null;

  if (scope === "following" && !task.seriesId) {
    return fail(422, "To zadanie się nie powtarza");
  }
  if (task.seriesId && data.dueDate === null) {
    return fail(422, "Wystąpienie serii musi mieć termin — od niego liczą się kolejne");
  }

  if (crm && (data.expertId || data.stageId)) {
    return fail(422, "Zadanie sprzedażowe nie ma etapu projektu ani eksperta zewnętrznego");
  }
  if (data.stageId && data.stageId !== task.stageId) {
    const stageError = await checkTaskStage(data.stageId, task.projectId);
    if (stageError) return fail(stageError.status, stageError.error);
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

  // Termin sprawdzany na stanie po zmianie — np. zmiana zadania na spotkanie bez daty to 422.
  let timing: { startAt: Date | null; dueDate: Date | null } | null = null;
  if (
    data.kind !== undefined ||
    data.hasTime !== undefined ||
    data.startAt !== undefined ||
    data.dueDate !== undefined
  ) {
    const resolved = resolveTiming({
      kind: data.kind ?? task.kind,
      hasTime: data.hasTime ?? task.hasTime,
      startAt: data.startAt !== undefined ? data.startAt : task.startAt,
      dueDate: data.dueDate !== undefined ? data.dueDate : task.dueDate,
    });
    if ("error" in resolved) return fail(resolved.status, resolved.error);
    timing = resolved;
  }

  if (data.contactId) {
    const contactError = await checkTaskContact(data.contactId, task.clientId);
    if (contactError) return fail(contactError.status, contactError.error);
  }

  const completedAt =
    data.status === "DONE" ? task.completedAt ?? new Date() : data.status ? null : task.completedAt;
  const completing = data.status === "DONE" && task.status !== "DONE";

  // Wystapienie serii zmienione "tylko to" staje sie wyjatkiem — generator nie bierze
  // go za wzor kolejnych. Sama zmiana statusu (odhaczenie) wyjatku nie robi, podobnie
  // zapis formularza bez zmian. Porownanie z zapisanym stanem, bo formularz wysyla wszystko.
  const stored = task as unknown as Record<string, unknown>;
  const changesTemplate = Object.entries({ ...data, ...(timing ?? {}) }).some(
    ([key, value]) => key !== "status" && value !== undefined && differs(value, stored[key]),
  );
  const seriesException = task.seriesId
    ? scope === "following"
      ? { seriesException: false }
      : changesTemplate
        ? { seriesException: true }
        : {}
    : {};

  // "To i kolejne": pozniejsze niezamkniete wystapienia, do ktorych ta osoba ma prawo zapisu.
  const following =
    scope === "following" ? await followingOccurrences({ id, seriesId: task.seriesId, dueDate: task.dueDate }) : [];
  const shared: Record<string, unknown> = {};
  for (const key of PROPAGATED_KEYS) if (data[key] !== undefined) shared[key] = data[key];
  let skipped = 0;
  const applicable = following.filter((occ) => {
    const p = taskPermissions(user.id, user.role, occ);
    const ok = p.canWrite && (!reassigning || occ.assigneeId === data.assigneeId || p.canReassign);
    if (!ok) skipped += 1;
    return ok;
  });

  const updated = await prisma.$transaction(
    async (tx) => {
      // Nowy wykonawca przestaje byc wspolpracownikiem — jedna osoba, jedna rola.
      if (reassigning && data.assigneeId) {
        await tx.taskCollaborator.deleteMany({
          where: { taskId: { in: [id, ...applicable.map((o) => o.id)] }, userId: data.assigneeId },
        });
      }
      const saved = await tx.task.update({
        where: { id },
        data: { ...data, ...(timing ?? {}), completedAt, ...seriesException },
      });
      for (const occ of applicable) {
        // Dzien kolejnego wystapienia zostaje wg reguly; godzina i dlugosc ida za tym wystapieniem.
        const retimed =
          timing && saved.dueDate
            ? retimeOccurrence(occ, { startAt: saved.startAt, dueDate: saved.dueDate, hasTime: saved.hasTime })
            : {};
        await tx.task.update({
          where: { id: occ.id },
          data: { ...shared, ...retimed, seriesException: false },
        });
      }
      return saved;
    },
    { timeout: 20_000 },
  );

  if (task.projectId) await refreshRag(task.projectId);
  if (completing) {
    await recordClientContact({
      clientId: updated.clientId,
      kind: updated.kind,
      startAt: updated.startAt,
      dueDate: updated.dueDate,
    });
  }
  if (reassigning) {
    await notifyTaskPeople({ task, actorId: user.id, assigneeId: data.assigneeId });
  }
  if (isScheduledKind(task.kind) || isScheduledKind(updated.kind)) {
    queueGooglePush(
      [id, ...applicable.map((o) => o.id)],
      [...peopleOf(task), ...applicable.flatMap(peopleOf)],
    );
  }
  await audit(user.id, "UPDATE", "task", id, {
    ...data,
    ...(scope === "following" ? { scope, following: applicable.length, skipped } : {}),
  });
  return ok({ ...updated, appliedToFollowing: applicable.length, skippedFollowing: skipped });
});

export const DELETE = withAuth<Ctx>("tasks", async (user, req, ctx) => {
  const { id } = await ctx.params;
  const scope = scopeOf(req);
  const task = await prisma.task.findUnique({
    where: { id },
    select: { ...TASK_ACCESS_SELECT, seriesId: true, dueDate: true },
  });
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

  if (scope === "following") {
    if (!task.seriesId) return fail(422, "To zadanie się nie powtarza");
    // To i kolejne: wystapienia znikaja, seria sie konczy — nic nowego juz nie powstanie.
    const { deletedIds, people } = await endSeriesAfter(
      { id, seriesId: task.seriesId, dueDate: task.dueDate },
      { includeSelf: true },
    );
    if (task.projectId) await refreshRag(task.projectId);
    if (isScheduledKind(task.kind)) queueGooglePush(deletedIds, people);
    await audit(user.id, "DELETE", "task", id, { scope, deleted: deletedIds.length, seriesId: task.seriesId });
    return ok({ deleted: true, count: deletedIds.length });
  }

  await prisma.task.delete({ where: { id } });
  if (task.projectId) await refreshRag(task.projectId);
  if (isScheduledKind(task.kind)) queueGooglePush([id], peopleOf(task));
  await audit(user.id, "DELETE", "task", id);
  return ok({ deleted: true, count: 1 });
});
