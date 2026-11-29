import { prisma } from "@/lib/prisma";
import { withAuth, parseBody, ok, fail } from "@/server/api";
import { objectiveUpdateSchema } from "@/server/validators/schemas";
import { audit } from "@/server/services/audit";
import { freezeKeyResults, unfreezeKeyResults, userExists } from "@/server/services/kpi";

type Ctx = { params: Promise<{ id: string }> };

export const PATCH = withAuth<Ctx>("kpi", async (user, req, ctx) => {
  const { id } = await ctx.params;
  const existing = await prisma.objective.findUnique({ where: { id } });
  if (!existing) return fail(404, "Cel nie istnieje");

  const data = await parseBody(req, objectiveUpdateSchema);
  if (!(await userExists(data.ownerId))) return fail(422, "Wskazany właściciel nie istnieje");

  // Okres sprawdzamy po zlozeniu z obecnym stanem — zmiana samego konca
  // tez moze go przestawic przed poczatek.
  const start = data.periodStart ?? existing.periodStart;
  const end = data.periodEnd ?? existing.periodEnd;
  if (end < start) return fail(422, "Koniec okresu nie może być przed jego początkiem");

  const objective = await prisma.objective.update({ where: { id }, data });

  if (data.status === "CLOSED" && existing.status !== "CLOSED") await freezeKeyResults(id);
  if (data.status === "ACTIVE" && existing.status === "CLOSED") await unfreezeKeyResults(id);

  await audit(user.id, "UPDATE", "objective", id, data);
  return ok(objective);
});

export const DELETE = withAuth<Ctx>("kpi", async (user, _req, ctx) => {
  const { id } = await ctx.params;
  const existing = await prisma.objective.findUnique({
    where: { id },
    select: { title: true, _count: { select: { keyResults: true } } },
  });
  if (!existing) return fail(404, "Cel nie istnieje");

  await prisma.objective.delete({ where: { id } });
  await audit(user.id, "DELETE", "objective", id, {
    title: existing.title,
    keyResults: existing._count.keyResults,
  });
  return ok({ deleted: true });
});
