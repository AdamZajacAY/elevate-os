import { prisma } from "@/lib/prisma";
import { withAuth, parseBody, ok, fail } from "@/server/api";
import { kpiCreateSchema } from "@/server/validators/schemas";
import { audit } from "@/server/services/audit";
import {
  getKpiViews,
  loadMetricContext,
  normalizeKpiFields,
  userExists,
} from "@/server/services/kpi";

/**
 * Pulpit KPI. Modul `kpi` jest dostepny wylacznie dla ADMIN i PARTNER (rbac.ts) —
 * te same role, ktore widza Finanse — wiec wartosci pieniezne nie wymagaja
 * tu redakcji. Otwarcie modulu dla konsultanta wymagaloby jej dolozenia.
 */
export const GET = withAuth("kpi", async () => {
  const ctx = await loadMetricContext();
  return ok(await getKpiViews(ctx));
});

export const POST = withAuth("kpi", async (user, req) => {
  const data = await parseBody(req, kpiCreateSchema);
  if (!(await userExists(data.filterOwnerId))) return fail(422, "Wskazany opiekun nie istnieje");

  const last = await prisma.kpiDefinition.aggregate({ _max: { position: true } });
  const kpi = await prisma.kpiDefinition.create({
    data: {
      name: data.name,
      description: data.description ?? null,
      metric: data.metric,
      period: data.period,
      target: data.target ?? null,
      warnThreshold: data.warnThreshold,
      isVisible: data.isVisible,
      position: data.position ?? (last._max.position ?? -1) + 1,
      ...normalizeKpiFields(data),
    },
  });

  await audit(user.id, "CREATE", "kpiDefinition", kpi.id, { name: kpi.name, metric: kpi.metric });
  return ok(kpi, 201);
});
