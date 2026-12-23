import { prisma } from "@/lib/prisma";
import { withAuth, parseBody, ok, fail } from "@/server/api";
import { commentCreateSchema } from "@/server/validators/schemas";
import { notifyMentions } from "@/server/services/notifications";
import { audit } from "@/server/services/audit";
import {
  resolveTarget,
  targetLink,
  targetNotFound,
  visibleMentions,
} from "@/server/services/discussion";

/** Watek komentarzy zadania (`?taskId=`) albo projektu (`?projectId=`). */
export const GET = withAuth("tasks", async (user, req) => {
  const url = new URL(req.url);
  const ref = {
    taskId: url.searchParams.get("taskId"),
    projectId: url.searchParams.get("projectId"),
  };
  if (!ref.taskId === !ref.projectId) return fail(422, "Podaj taskId albo projectId");

  // Bez tego sprawdzenia dowolne id oddawalo caly watek komentarzy razem
  // z autorami — takze z projektu, ktorego uzytkownik nie widzi.
  const target = await resolveTarget(user, ref);
  if (!target) return fail(404, targetNotFound(ref));

  const comments = await prisma.comment.findMany({
    where: target.kind === "task" ? { taskId: target.id } : { projectId: target.id },
    include: { author: { select: { id: true, fullName: true } } },
    orderBy: { createdAt: "asc" },
  });
  return ok(comments);
});

export const POST = withAuth("tasks", async (user, req) => {
  const data = await parseBody(req, commentCreateSchema);

  // Komentowac moze ten, kto widzi zadanie albo projekt — ta sama regula co lista
  // i karta (wykonawca, wspolpracownik, zespol projektu, pelny odczyt portfela).
  const target = await resolveTarget(user, data);
  if (!target) return fail(404, targetNotFound(data));

  const mentions = await visibleMentions(data.mentions, target, user.id);
  const comment = await prisma.comment.create({
    data: {
      taskId: target.kind === "task" ? target.id : null,
      projectId: target.kind === "project" ? target.id : null,
      authorId: user.id,
      body: data.body,
      // Wzmianki trzymane jako lista id po przecinku.
      mentions: mentions.length > 0 ? mentions.join(",") : null,
    },
    include: { author: { select: { id: true, fullName: true } } },
  });

  const notified = await notifyMentions({
    mentionedIds: mentions,
    authorId: user.id,
    authorName: user.fullName,
    target: { code: target.code, title: target.title, link: targetLink(target) },
    excerpt: data.body.slice(0, 120),
  });

  await audit(user.id, "CREATE", "comment", comment.id, {
    [target.kind === "task" ? "taskId" : "projectId"]: target.id,
    notified,
  });
  return ok(comment, 201);
});
