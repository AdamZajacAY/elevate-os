import { prisma } from "@/lib/prisma";
import { withAuth, parseBody, ok, fail } from "@/server/api";
import { clientUpdateSchema } from "@/server/validators/schemas";
import { redactMany, redactOpportunity } from "@/lib/redact";
import {
  isAdmin,
  canAssignCrmOwner,
  canEditClientAgreements,
  hasFullCrm,
  opportunityScopeWhere,
  projectScopeWhere,
} from "@/lib/rbac";
import { audit } from "@/server/services/audit";
import { activeUserIds } from "@/server/services/tasks";
import { clientAccess } from "@/server/access";

type Ctx = { params: Promise<{ id: string }> };

export const GET = withAuth<Ctx>("crm", async (user, _req, ctx) => {
  const { id } = await ctx.params;
  if (!(await clientAccess(user.id, user.role, id))) return fail(404, "Klient nie istnieje");

  const client = await prisma.client.findUnique({
    where: { id },
    include: {
      contacts: { orderBy: [{ isPrimary: "desc" }, { fullName: "asc" }] },
      // Konsultant widzi przy kliencie tylko szanse i projekty ze swojego zakresu.
      opportunities: {
        where: opportunityScopeWhere(user.role, user.id),
        include: { owner: { select: { fullName: true } } },
        orderBy: { createdAt: "desc" },
      },
      projects: {
        where: projectScopeWhere(user.role, user.id),
        select: {
          id: true,
          code: true,
          name: true,
          phase: true,
          status: true,
          ragStatus: true,
          contractValue: true,
          startDate: true,
          endDate: true,
        },
        orderBy: { createdAt: "desc" },
      },
      meetingNotes: {
        // Konsultant przy cudzym kliencie (widocznym przez swoja szanse) — tylko wlasne notatki.
        where: hasFullCrm(user.role)
          ? {}
          : { OR: [{ authorId: user.id }, { client: { ownerId: user.id } }] },
        orderBy: { meetingDate: "desc" },
        take: 10,
      },
    },
  });
  if (!client) return fail(404, "Klient nie istnieje");

  return ok({
    ...client,
    projects: redactMany("project", user.role, client.projects),
    opportunities: client.opportunities.map((o) =>
      redactOpportunity(user.role, user.id, o, client.ownerId),
    ),
  });
});

export const PATCH = withAuth<Ctx>("crm", async (user, req, ctx) => {
  const { id } = await ctx.params;
  const access = await clientAccess(user.id, user.role, id);
  if (!access) return fail(404, "Klient nie istnieje");
  if (!access.canManage) return fail(403, "Dane klienta zmienia jego opiekun, Partner albo Administrator");

  const data = await parseBody(req, clientUpdateSchema);

  // Zmiana opiekuna — tylko Partner i Administrator; konsultant nie oddaje ani nie przejmuje klienta.
  if (
    !canAssignCrmOwner(user.role) &&
    data.ownerId !== undefined &&
    data.ownerId !== access.ownerId
  ) {
    return fail(403, "Opiekuna klienta zmienia Partner albo Administrator");
  }

  if (data.nip) {
    const duplicate = await prisma.client.findFirst({
      where: { nip: data.nip, id: { not: id } },
    });
    if (duplicate) return fail(409, `Klient o tym NIP już istnieje: ${duplicate.name}`);
  }
  const touchesAgreements = data.contractStatus !== undefined || data.ndaStatus !== undefined;
  if (data.ownerId || touchesAgreements) {
    const current = await prisma.client.findUnique({ where: { id }, select: { ownerId: true } });
    if (!current) return fail(404, "Klient nie istnieje");

    // Umowe i NDA potwierdza opiekun albo Administrator. Liczy sie opiekun sprzed
    // tego zadania — inaczej wystarczyloby w jednym PATCH wpisac siebie jako opiekuna.
    if (touchesAgreements && !canEditClientAgreements(user.role, user.id, current.ownerId)) {
      return fail(403, "Status umowy i NDA zmienia opiekun klienta albo Administrator");
    }
    // Sprawdzamy tylko zmiane opiekuna — klient z opiekunem, ktory odszedl, musi dac
    // sie edytowac bez wymuszania od razu nowego opiekuna.
    if (
      data.ownerId &&
      data.ownerId !== current.ownerId &&
      !(await activeUserIds([data.ownerId])).has(data.ownerId)
    ) {
      return fail(422, "Opiekun musi być aktywnym użytkownikiem");
    }
  }

  const client = await prisma.client.update({
    where: { id },
    data: { ...data, ...(data.nip !== undefined ? { nip: data.nip || null } : {}) },
  });
  await audit(user.id, "UPDATE", "client", id, data);
  return ok(client);
});

export const DELETE = withAuth<Ctx>("crm", async (user, _req, ctx) => {
  const { id } = await ctx.params;
  if (!isAdmin(user.role)) return fail(403, "Usuwanie klientów tylko dla Administratora");

  // Klient z projektami zostaje — historia współpracy jest wartościowa sama w sobie.
  const projects = await prisma.project.count({ where: { clientId: id } });
  if (projects > 0) {
    return fail(409, `Klient ma ${projects} projektów — oznacz go jako UTRACONY zamiast usuwać`);
  }

  await prisma.client.delete({ where: { id } });
  await audit(user.id, "DELETE", "client", id);
  return ok({ deleted: true });
});
