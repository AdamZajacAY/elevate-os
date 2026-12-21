import { prisma } from "@/lib/prisma";
import { withAuth, parseBody, ok, fail } from "@/server/api";
import { canWriteProject, projectScopeWhere } from "@/lib/rbac";
import { checklistItemCreateSchema } from "@/server/validators/schemas";
import { audit } from "@/server/services/audit";

/**
 * Wlasna pozycja checklisty projektu — dopisywana do tej z szablonu typu uslugi.
 * Strukture checklisty prowadzi opiekun projektu (albo Administrator), tak jak
 * harmonogram; odhaczac moze szersze grono (PATCH w `[id]`).
 */
export const POST = withAuth("projects", async (user, req) => {
  const data = await parseBody(req, checklistItemCreateSchema);
  const project = await prisma.project.findFirst({
    where: { id: data.projectId, ...projectScopeWhere(user.role, user.id) },
    select: { id: true, ownerId: true, phase: true },
  });
  if (!project) return fail(404, "Projekt nie istnieje");
  if (!canWriteProject(user.role, user.id, project)) {
    return fail(403, "Checklistę projektu prowadzi jego opiekun");
  }

  const last = await prisma.projectChecklistItem.findFirst({
    where: { projectId: project.id },
    orderBy: { position: "desc" },
    select: { position: true },
  });
  const item = await prisma.projectChecklistItem.create({
    data: {
      projectId: project.id,
      label: data.label,
      phase: data.phase ?? project.phase,
      position: (last?.position ?? -1) + 1,
    },
  });
  await audit(user.id, "CREATE", "checklist_item", item.id, { projectId: project.id, label: item.label });
  return ok(item, 201);
});
