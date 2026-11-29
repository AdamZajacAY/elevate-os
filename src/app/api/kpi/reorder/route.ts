import { prisma } from "@/lib/prisma";
import { withAuth, parseBody, ok } from "@/server/api";
import { kpiReorderSchema } from "@/server/validators/schemas";
import { audit } from "@/server/services/audit";

/**
 * Nowa kolejnosc wskaznikow — pozycja = indeks na liscie. Jedna transakcja
 * zamiast dwoch PATCH-y na zamiane miejsc: przerwane w polowie zostawialy
 * dwa wskazniki z ta sama pozycja.
 */
export const POST = withAuth("kpi", async (user, req) => {
  const { ids } = await parseBody(req, kpiReorderSchema);
  const known = await prisma.kpiDefinition.findMany({ where: { id: { in: ids } }, select: { id: true } });
  const knownIds = new Set(known.map((k) => k.id));
  const ordered = ids.filter((id) => knownIds.has(id));

  await prisma.$transaction(
    ordered.map((id, position) => prisma.kpiDefinition.update({ where: { id }, data: { position } })),
  );
  await audit(user.id, "REORDER", "kpiDefinition", null, { count: ordered.length });
  return ok({ reordered: ordered.length });
});
