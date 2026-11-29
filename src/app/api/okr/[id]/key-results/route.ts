import { prisma } from "@/lib/prisma";
import { withAuth, parseBody, ok, fail } from "@/server/api";
import { keyResultCreateSchema } from "@/server/validators/schemas";
import { audit } from "@/server/services/audit";
import { normalizeKeyResultFields, userExists } from "@/server/services/kpi";

type Ctx = { params: Promise<{ id: string }> };

export const POST = withAuth<Ctx>("kpi", async (user, req, ctx) => {
  const { id: objectiveId } = await ctx.params;
  const objective = await prisma.objective.findUnique({
    where: { id: objectiveId },
    select: { status: true },
  });
  if (!objective) return fail(404, "Cel nie istnieje");
  if (objective.status === "CLOSED") {
    return fail(409, "Cel jest zamknięty — otwórz go ponownie, żeby dodać rezultat");
  }

  const data = await parseBody(req, keyResultCreateSchema);
  if (!(await userExists(data.filterOwnerId))) return fail(422, "Wskazany opiekun nie istnieje");

  const last = await prisma.keyResult.aggregate({
    where: { objectiveId },
    _max: { position: true },
  });
  const keyResult = await prisma.keyResult.create({
    data: {
      objectiveId,
      title: data.title,
      startValue: data.startValue,
      targetValue: data.targetValue,
      weight: data.weight,
      position: data.position ?? (last._max.position ?? -1) + 1,
      ...normalizeKeyResultFields(data),
    },
  });

  await audit(user.id, "CREATE", "keyResult", keyResult.id, { objectiveId, title: keyResult.title });
  return ok(keyResult, 201);
});
