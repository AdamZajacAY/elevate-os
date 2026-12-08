import { prisma } from "@/lib/prisma";
import { withAuth, parseBody, ok, fail } from "@/server/api";
import { opportunityUpdateSchema } from "@/server/validators/schemas";
import { redactOpportunity } from "@/lib/redact";
import { canAssignCrmOwner, isAdmin } from "@/lib/rbac";
import { clientAccess, opportunityAccess } from "@/server/access";
import { activeUserIds } from "@/server/services/tasks";
import { audit } from "@/server/services/audit";
import { isTerminalStage } from "@/lib/domain";

type Ctx = { params: Promise<{ id: string }> };

export const PATCH = withAuth<Ctx>("crm", async (user, req, ctx) => {
  const { id } = await ctx.params;
  // Szanse edytuje ten, kto ja prowadzi; konsultant spoza niej dostaje 404, nie 403 —
  // nie musi wiedziec, ze taka szansa istnieje.
  const existing = await opportunityAccess(user.id, user.role, id);
  if (!existing) return fail(404, "Szansa nie istnieje");

  const data = await parseBody(req, opportunityUpdateSchema);

  if (data.ownerId !== undefined && data.ownerId !== existing.ownerId) {
    if (!canAssignCrmOwner(user.role)) {
      return fail(403, "Opiekuna szansy zmienia Partner albo Administrator");
    }
    if (data.ownerId && !(await activeUserIds([data.ownerId])).has(data.ownerId)) {
      return fail(422, "Opiekun musi być aktywnym użytkownikiem");
    }
  }
  // Przeniesienie do innego klienta — tylko w obrebie wlasnego zakresu.
  let clientOwnerId = existing.client.ownerId;
  if (data.clientId !== undefined && data.clientId !== existing.clientId) {
    const target = await clientAccess(user.id, user.role, data.clientId);
    if (!target) return fail(422, "Wskazany klient nie istnieje");
    clientOwnerId = target.ownerId;
  }

  // Rozstrzygniecie idzie wylacznie przez /close: tam zbierane sa czynniki decyzji
  // i tam wygrana zaklada projekt do uzupelnienia. Zwykla edycja omijalaby oba kroki.
  if (
    data.status === "WON" ||
    data.status === "LOST" ||
    (data.stage !== undefined && isTerminalStage(data.stage))
  ) {
    return fail(422, "Szansę zamyka się przyciskiem „Rozstrzygnij” — wtedy zakup zakłada projekt");
  }

  // Wartosc zapisuje kazdy, kto szanse prowadzi — konsultant tez, bo wycena jest
  // czescia jego oferty. Do tego miejsca dochodzi tylko ten, kto szanse prowadzi.
  const opportunity = await prisma.opportunity.update({ where: { id }, data });
  await audit(user.id, "UPDATE", "opportunity", id, data);
  return ok(redactOpportunity(user.role, user.id, opportunity, clientOwnerId));
});

export const DELETE = withAuth<Ctx>("crm", async (user, _req, ctx) => {
  const { id } = await ctx.params;
  if (!isAdmin(user.role)) return fail(403, "Usuwanie szans tylko dla Administratora");
  await prisma.opportunity.delete({ where: { id } });
  await audit(user.id, "DELETE", "opportunity", id);
  return ok({ deleted: true });
});
