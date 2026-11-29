import { prisma } from "@/lib/prisma";
import { withAuth, parseBody, ok, fail } from "@/server/api";
import { kpiUpdateSchema } from "@/server/validators/schemas";
import { audit } from "@/server/services/audit";
import { normalizeKpiFields, userExists } from "@/server/services/kpi";

type Ctx = { params: Promise<{ id: string }> };

export const PATCH = withAuth<Ctx>("kpi", async (user, req, ctx) => {
  const { id } = await ctx.params;
  const existing = await prisma.kpiDefinition.findUnique({ where: { id } });
  if (!existing) return fail(404, "Wskaźnik nie istnieje");

  const data = await parseBody(req, kpiUpdateSchema);
  if (!(await userExists(data.filterOwnerId))) return fail(422, "Wskazany opiekun nie istnieje");

  // Pola zalezne od rodzaju wskaznika liczymy ze stanu PO zmianie — zmiana
  // metryki musi przeliczyc jednostke i filtry, nawet gdy ich nie przyslano.
  const merged = { ...existing, ...data };
  const kpi = await prisma.kpiDefinition.update({
    where: { id },
    data: { ...data, ...normalizeKpiFields(merged) },
  });

  await audit(user.id, "UPDATE", "kpiDefinition", id, data);
  return ok(kpi);
});

/**
 * Wskaznik to konfiguracja widoku, nie dane zrodlowe — usuniecie nie zabiera
 * zadnej szansy ani projektu. Znikaja wylacznie jego wpisy reczne.
 */
export const DELETE = withAuth<Ctx>("kpi", async (user, _req, ctx) => {
  const { id } = await ctx.params;
  const existing = await prisma.kpiDefinition.findUnique({
    where: { id },
    select: { name: true, _count: { select: { entries: true } } },
  });
  if (!existing) return fail(404, "Wskaźnik nie istnieje");

  await prisma.kpiDefinition.delete({ where: { id } });
  await audit(user.id, "DELETE", "kpiDefinition", id, {
    name: existing.name,
    entries: existing._count.entries,
  });
  return ok({ deleted: true });
});
