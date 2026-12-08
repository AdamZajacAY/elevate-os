import { prisma } from "@/lib/prisma";
import { withAuth, parseBody, ok, fail } from "@/server/api";
import { opportunityCreateSchema } from "@/server/validators/schemas";
import { redactOpportunity } from "@/lib/redact";
import { canAssignCrmOwner, opportunityScopeWhere } from "@/lib/rbac";
import { clientAccess } from "@/server/access";
import { activeUserIds } from "@/server/services/tasks";
import { audit } from "@/server/services/audit";

export const GET = withAuth("crm", async (user, req) => {
  const url = new URL(req.url);
  const stage = url.searchParams.get("stage");
  const status = url.searchParams.get("status");
  const clientId = url.searchParams.get("clientId");

  const opportunities = await prisma.opportunity.findMany({
    where: {
      AND: [opportunityScopeWhere(user.role, user.id)],
      ...(stage ? { stage } : {}),
      ...(status ? { status } : {}),
      ...(clientId ? { clientId } : {}),
    },
    include: {
      client: { select: { id: true, name: true, segment: true, ownerId: true } },
      owner: { select: { id: true, fullName: true } },
    },
    orderBy: [{ expectedCloseDate: "asc" }, { createdAt: "desc" }],
  });

  return ok(
    opportunities.map((o) => redactOpportunity(user.role, user.id, o, o.client.ownerId)),
  );
});

export const POST = withAuth("crm", async (user, req) => {
  const data = await parseBody(req, opportunityCreateSchema);

  // Szanse zaklada sie przy klientach z wlasnego zakresu — konsultant przy swoich
  // i tych, u ktorych juz prowadzi sprzedaz. Cudzy klient = "nie istnieje".
  const client = await clientAccess(user.id, user.role, data.clientId);
  if (!client) return fail(422, "Wskazany klient nie istnieje");

  // Konsultant prowadzi szanse, ktore zaklada — nie zaklada ich na kogos innego.
  if (!canAssignCrmOwner(user.role) && data.ownerId && data.ownerId !== user.id) {
    return fail(403, "Szansę zakładasz jako jej opiekun — przydział komuś innemu ustala Partner albo Administrator");
  }
  const ownerId = data.ownerId ?? user.id;
  if (ownerId !== user.id && !(await activeUserIds([ownerId])).has(ownerId)) {
    return fail(422, "Opiekun musi być aktywnym użytkownikiem");
  }

  const opportunity = await prisma.opportunity.create({
    data: { ...data, ownerId, serviceType: data.serviceType ?? null },
  });

  await audit(user.id, "CREATE", "opportunity", opportunity.id, { title: opportunity.title });
  return ok(redactOpportunity(user.role, user.id, opportunity, client.ownerId), 201);
});
