import { prisma } from "@/lib/prisma";
import { withAuth, ok, fail } from "@/server/api";
import { audit } from "@/server/services/audit";
import { disableTwoFactor } from "@/server/services/twoFactor";
import { revokeSessions } from "@/server/session";

type Ctx = { params: Promise<{ id: string }> };

/**
 * Reset weryfikacji dwuetapowej cudzego konta — zgubiony albo wymieniony telefon
 * bez kodow zapasowych. Wylogowuje tez wszystkie sesje konta: jesli telefon
 * zostal skradziony, sesje na nim nie powinny przetrwac resetu.
 * Wlasne konto Administrator wylacza w swoich ustawieniach (kodem), nie tutaj.
 */
export const DELETE = withAuth<Ctx>("admin", async (user, _req, ctx) => {
  const { id } = await ctx.params;
  if (id === user.id) return fail(409, "Własną weryfikację wyłączasz w Usprawnienia → Twoje dane i prywatność");

  const target = await prisma.user.findUnique({ where: { id }, select: { totpEnabledAt: true, anonymizedAt: true } });
  if (!target || target.anonymizedAt) return fail(404, "Konto nie istnieje");
  if (!target.totpEnabledAt) return fail(409, "To konto nie ma włączonej weryfikacji dwuetapowej");

  await disableTwoFactor(id);
  await revokeSessions(id);
  await audit(user.id, "TWO_FACTOR_RESET", "user", id);
  return ok({ reset: true });
});
