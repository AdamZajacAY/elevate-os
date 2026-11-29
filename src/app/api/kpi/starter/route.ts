import { prisma } from "@/lib/prisma";
import { withAuth, ok } from "@/server/api";
import { audit } from "@/server/services/audit";
import { METRICS, STARTER_KPIS } from "@/lib/kpi";

/**
 * Zestaw startowy wskaznikow. Dokladany, nie nadpisywany: wskaznik z tej samej
 * metryki bez filtrow juz istnieje — pomijamy go, zeby drugie klikniecie nie
 * zdublowalo pulpitu.
 */
export const POST = withAuth("kpi", async (user) => {
  const existing = await prisma.kpiDefinition.findMany({
    where: { filterSource: null, filterServiceType: null, filterOwnerId: null },
    select: { metric: true },
  });
  const present = new Set(existing.map((k) => k.metric));
  const last = await prisma.kpiDefinition.aggregate({ _max: { position: true } });
  let position = (last._max.position ?? -1) + 1;

  const toCreate = STARTER_KPIS.filter((s) => !present.has(s.metric)).map((s) => {
    const m = METRICS[s.metric];
    return {
      name: m.label,
      metric: s.metric,
      category: m.category,
      period: s.period,
      direction: m.direction,
      position: position++,
    };
  });

  if (toCreate.length > 0) await prisma.kpiDefinition.createMany({ data: toCreate });
  await audit(user.id, "CREATE", "kpiDefinition", null, { starter: toCreate.length });
  return ok({ created: toCreate.length }, 201);
});
