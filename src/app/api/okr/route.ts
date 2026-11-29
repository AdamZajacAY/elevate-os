import { prisma } from "@/lib/prisma";
import { withAuth, parseBody, ok, fail } from "@/server/api";
import { objectiveCreateSchema } from "@/server/validators/schemas";
import { audit } from "@/server/services/audit";
import { getObjectiveViews, loadMetricContext, userExists } from "@/server/services/kpi";

export const GET = withAuth("kpi", async () => {
  const ctx = await loadMetricContext();
  return ok(await getObjectiveViews(ctx));
});

export const POST = withAuth("kpi", async (user, req) => {
  const data = await parseBody(req, objectiveCreateSchema);
  const ownerId = data.ownerId === undefined ? user.id : data.ownerId;
  if (!(await userExists(ownerId))) return fail(422, "Wskazany właściciel nie istnieje");

  const last = await prisma.objective.aggregate({ _max: { position: true } });
  const objective = await prisma.objective.create({
    data: {
      title: data.title,
      description: data.description ?? null,
      periodStart: data.periodStart,
      periodEnd: data.periodEnd,
      ownerId,
      status: data.status,
      position: data.position ?? (last._max.position ?? -1) + 1,
    },
  });

  await audit(user.id, "CREATE", "objective", objective.id, { title: objective.title });
  return ok(objective, 201);
});
