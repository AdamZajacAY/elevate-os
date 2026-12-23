import { prisma } from "@/lib/prisma";
import { withAuth, parseBody, ok, fail } from "@/server/api";
import { noteCreateSchema } from "@/server/validators/schemas";
import { audit } from "@/server/services/audit";
import { NOTE_SELECT, resolveTarget, targetNotFound } from "@/server/services/discussion";

/**
 * Nowa notatka przy zadaniu albo projekcie. Dodaje ja kazdy, kto widzi zadanie
 * lub projekt — notatki sa wiedza zespolu, jak komentarze.
 */
export const POST = withAuth("tasks", async (user, req) => {
  const data = await parseBody(req, noteCreateSchema);
  const target = await resolveTarget(user, data);
  if (!target) return fail(404, targetNotFound(data));

  const note = await prisma.note.create({
    data: {
      taskId: target.kind === "task" ? target.id : null,
      projectId: target.kind === "project" ? target.id : null,
      title: data.title ?? null,
      body: data.body,
      isPinned: data.isPinned,
      authorId: user.id,
    },
    select: NOTE_SELECT,
  });

  // W dzienniku sam tytul — tresc notatki bywa notatka z rozmowy z konkretna osoba.
  await audit(user.id, "CREATE", "note", note.id, {
    [target.kind === "task" ? "taskId" : "projectId"]: target.id,
    title: note.title,
    isPinned: note.isPinned,
  });
  return ok(note, 201);
});
