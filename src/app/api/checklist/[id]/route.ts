import { prisma } from "@/lib/prisma";
import { withAuth, parseBody, ok, fail } from "@/server/api";
import { canReadAllProjects, canWriteProject } from "@/lib/rbac";
import { canViewProject } from "@/server/access";
import { checklistItemUpdateSchema } from "@/server/validators/schemas";
import { audit } from "@/server/services/audit";
import type { CurrentUser } from "@/server/session";

type Ctx = { params: Promise<{ id: string }> };

async function loadItem(id: string) {
  return prisma.projectChecklistItem.findUnique({
    where: { id },
    include: {
      project: { select: { id: true, ownerId: true, tasks: { select: { assigneeId: true } } } },
    },
  });
}

type LoadedItem = NonNullable<Awaited<ReturnType<typeof loadItem>>>;

/** Pozycja z cudzego projektu to 404, nie 403 — nie zdradzamy, ze istnieje. */
async function denied(user: CurrentUser, item: LoadedItem, message: string) {
  return (await canViewProject(user.id, user.role, item.project.id))
    ? fail(403, message)
    : fail(404, "Pozycja checklisty nie istnieje");
}

/**
 * Odhaczenie (`isDone`) — odwracalne, z zapisem kto i kiedy; moze je zrobic opiekun,
 * pelny odczyt portfela albo wykonawca zadania w projekcie.
 * Zmiana tresci lub fazy (`label`, `phase`) — tylko opiekun projektu albo Administrator.
 */
export const PATCH = withAuth<Ctx>("projects", async (user, req, ctx) => {
  const { id } = await ctx.params;
  const body = await parseBody(req, checklistItemUpdateSchema);

  const item = await loadItem(id);
  if (!item) return fail(404, "Pozycja checklisty nie istnieje");

  const editsContent = body.label !== undefined || body.phase !== undefined;
  if (editsContent && !canWriteProject(user.role, user.id, item.project)) {
    return denied(user, item, "Treść checklisty zmienia opiekun projektu");
  }
  if (body.isDone !== undefined) {
    const mayTick =
      canReadAllProjects(user.role) ||
      item.project.ownerId === user.id ||
      item.project.tasks.some((t) => t.assigneeId === user.id);
    if (!mayTick) return denied(user, item, "Brak uprawnien do zapisu");
  }

  const updated = await prisma.projectChecklistItem.update({
    where: { id },
    data: {
      ...(body.label !== undefined ? { label: body.label } : {}),
      ...(body.phase !== undefined ? { phase: body.phase } : {}),
      ...(body.isDone !== undefined
        ? {
            isDone: body.isDone,
            doneAt: body.isDone ? new Date() : null,
            doneById: body.isDone ? user.id : null,
          }
        : {}),
    },
  });
  if (editsContent) {
    await audit(user.id, "UPDATE", "checklist_item", id, {
      ...(body.label !== undefined ? { label: { from: item.label, to: body.label } } : {}),
      ...(body.phase !== undefined ? { phase: { from: item.phase, to: body.phase } } : {}),
    });
  }
  return ok(updated);
});

/** Usuniecie pozycji — tylko opiekun projektu albo Administrator; tresc zostaje w dzienniku. */
export const DELETE = withAuth<Ctx>("projects", async (user, _req, ctx) => {
  const { id } = await ctx.params;
  const item = await loadItem(id);
  if (!item) return fail(404, "Pozycja checklisty nie istnieje");
  if (!canWriteProject(user.role, user.id, item.project)) {
    return denied(user, item, "Checklistę projektu prowadzi jego opiekun");
  }
  await prisma.projectChecklistItem.delete({ where: { id } });
  await audit(user.id, "DELETE", "checklist_item", id, {
    projectId: item.project.id,
    label: item.label,
    phase: item.phase,
    isDone: item.isDone,
  });
  return ok({ id });
});
