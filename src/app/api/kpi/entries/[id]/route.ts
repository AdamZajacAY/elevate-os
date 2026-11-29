import { prisma } from "@/lib/prisma";
import { withAuth, ok, fail } from "@/server/api";
import { audit } from "@/server/services/audit";

type Ctx = { params: Promise<{ id: string }> };

export const DELETE = withAuth<Ctx>("kpi", async (user, _req, ctx) => {
  const { id } = await ctx.params;
  const entry = await prisma.kpiEntry.findUnique({ where: { id }, select: { kpiId: true, value: true } });
  if (!entry) return fail(404, "Wpis nie istnieje");

  await prisma.kpiEntry.delete({ where: { id } });
  await audit(user.id, "DELETE", "kpiEntry", id, entry);
  return ok({ deleted: true });
});
