import { prisma } from "@/lib/prisma";
import { withAuth, parseBody, ok, fail } from "@/server/api";
import { keyResultUpdateSchema } from "@/server/validators/schemas";
import { audit } from "@/server/services/audit";
import { normalizeKeyResultFields, userExists } from "@/server/services/kpi";

type Ctx = { params: Promise<{ id: string }> };

export const PATCH = withAuth<Ctx>("kpi", async (user, req, ctx) => {
  const { id } = await ctx.params;
  const existing = await prisma.keyResult.findUnique({
    where: { id },
    include: { objective: { select: { status: true } } },
  });
  if (!existing) return fail(404, "Rezultat nie istnieje");
  if (existing.objective.status === "CLOSED") {
    return fail(409, "Cel jest zamknięty — otwórz go ponownie, żeby edytować rezultat");
  }

  const data = await parseBody(req, keyResultUpdateSchema);
  if (!(await userExists(data.filterOwnerId))) return fail(422, "Wskazany opiekun nie istnieje");

  const merged = { ...existing, ...data };
  if (merged.kind === "METRIC" && !merged.metric) {
    return fail(422, "Wybierz wskaźnik, z którego liczy się rezultat");
  }
  if (merged.targetValue === merged.startValue) {
    return fail(422, "Wartość docelowa musi różnić się od startowej");
  }

  const normalized = normalizeKeyResultFields(merged);
  const keyResult = await prisma.keyResult.update({
    where: { id },
    data: {
      ...data,
      ...normalized,
      // Zmiana z recznego na "z danych" kasuje wartosc z check-inu — inaczej
      // po powrocie do recznego wyskoczylaby stara, nieaktualna liczba.
      ...(normalized.kind !== existing.kind ? { currentValue: null } : {}),
    },
  });

  await audit(user.id, "UPDATE", "keyResult", id, data);
  return ok(keyResult);
});

export const DELETE = withAuth<Ctx>("kpi", async (user, _req, ctx) => {
  const { id } = await ctx.params;
  const existing = await prisma.keyResult.findUnique({ where: { id }, select: { title: true } });
  if (!existing) return fail(404, "Rezultat nie istnieje");

  await prisma.keyResult.delete({ where: { id } });
  await audit(user.id, "DELETE", "keyResult", id, { title: existing.title });
  return ok({ deleted: true });
});
