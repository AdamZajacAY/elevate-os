import { prisma } from "@/lib/prisma";
import { withAuth, parseBody, ok, fail } from "@/server/api";
import { isAdmin } from "@/lib/rbac";
import { noteUpdateSchema } from "@/server/validators/schemas";
import { audit } from "@/server/services/audit";
import { NOTE_SELECT, resolveTarget } from "@/server/services/discussion";
import type { CurrentUser } from "@/server/session";

type Ctx = { params: Promise<{ id: string }> };

/**
 * Notatke zmienia, przypina i usuwa jej autor albo Administrator. Notatka spoza
 * zasiegu uzytkownika konczy sie 404 — tak samo jak nieistniejaca.
 */
async function loadNote(user: CurrentUser, id: string) {
  const note = await prisma.note.findUnique({
    where: { id },
    select: { id: true, taskId: true, projectId: true, authorId: true, title: true, body: true, isPinned: true },
  });
  if (!note || !(await resolveTarget(user, note))) return fail(404, "Notatka nie istnieje");
  if (!isAdmin(user.role) && note.authorId !== user.id) {
    return fail(403, "Notatkę zmienia jej autor albo Administrator");
  }
  return note;
}

export const PATCH = withAuth<Ctx>("tasks", async (user, req, ctx) => {
  const { id } = await ctx.params;
  const note = await loadNote(user, id);
  if (note instanceof Response) return note;
  const data = await parseBody(req, noteUpdateSchema);

  // "Edytowano" dotyczy tytulu i tresci — samo przypiecie nie jest zmiana notatki.
  const edited =
    (data.title !== undefined && data.title !== note.title) ||
    (data.body !== undefined && data.body !== note.body);
  const updated = await prisma.note.update({
    where: { id },
    data: { ...data, ...(edited ? { editedAt: new Date(), editedById: user.id } : {}) },
    select: NOTE_SELECT,
  });

  const changed = (Object.keys(data) as (keyof typeof data)[]).filter((k) => data[k] !== note[k]);
  await audit(user.id, "UPDATE", "note", id, {
    changed,
    title: updated.title,
    ...(changed.includes("isPinned") ? { isPinned: updated.isPinned } : {}),
  });
  return ok(updated);
});

export const DELETE = withAuth<Ctx>("tasks", async (user, _req, ctx) => {
  const { id } = await ctx.params;
  const note = await loadNote(user, id);
  if (note instanceof Response) return note;

  await prisma.note.delete({ where: { id } });
  await audit(user.id, "DELETE", "note", id, {
    [note.taskId ? "taskId" : "projectId"]: note.taskId ?? note.projectId,
    title: note.title,
  });
  return ok({ deleted: true });
});
