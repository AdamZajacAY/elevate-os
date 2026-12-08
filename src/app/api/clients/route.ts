import { prisma } from "@/lib/prisma";
import { withAuth, parseBody, ok, fail } from "@/server/api";
import { clientCreateSchema } from "@/server/validators/schemas";
import { audit } from "@/server/services/audit";
import { activeUserIds } from "@/server/services/tasks";
import {
  canAssignCrmOwner,
  clientScopeWhere,
  opportunityScopeWhere,
  projectScopeWhere,
} from "@/lib/rbac";

export const GET = withAuth("crm", async (user, req) => {
  const url = new URL(req.url);
  const status = url.searchParams.get("status");
  const q = url.searchParams.get("q")?.trim();

  const clients = await prisma.client.findMany({
    where: {
      AND: [clientScopeWhere(user.role, user.id)],
      ...(status ? { status } : {}),
      // `mode: "insensitive"` jawnie — w Postgresie `contains` domyslnie
      // rozroznia wielkosc liter, wiec bez tego szukanie "acme" nie znajdzie "ACME".
      ...(q
        ? {
            OR: [
              { name: { contains: q, mode: "insensitive" as const } },
              { nip: { contains: q } },
            ],
          }
        : {}),
    },
    include: {
      // Liczniki w zakresie roli — inaczej konsultant widzialby, ile szans i projektow
      // ma klient poza tym, co sam moze otworzyc.
      _count: {
        select: {
          contacts: true,
          projects: { where: projectScopeWhere(user.role, user.id) },
          opportunities: { where: opportunityScopeWhere(user.role, user.id) },
        },
      },
    },
    orderBy: { name: "asc" },
  });

  return ok(clients);
});

export const POST = withAuth("crm", async (user, req) => {
  const data = await parseBody(req, clientCreateSchema);

  // NIP jest opcjonalny, ale jesli podany — musi byc unikalny, inaczej ten sam
  // klient wchodzi do bazy dwa razy pod nieco innymi nazwami.
  if (data.nip) {
    const duplicate = await prisma.client.findFirst({
      where: { nip: data.nip },
      select: { name: true, owner: { select: { fullName: true } } },
    });
    if (duplicate) {
      // Konsultant nie widzi cudzych klientow — mowimy mu, do kogo sie zwrocic.
      const owner = duplicate.owner ? ` (opiekun: ${duplicate.owner.fullName})` : "";
      return fail(409, `Klient o tym NIP już istnieje: ${duplicate.name}${owner}`);
    }
  }

  // Konsultant zaklada klienta na siebie — przekazanie komus to decyzja Partnera.
  if (!canAssignCrmOwner(user.role) && data.ownerId !== undefined && data.ownerId !== user.id) {
    return fail(403, "Klienta zakładasz jako jego opiekun — przekazanie ustala Partner albo Administrator");
  }

  // Opiekun domyslnie = kto zaklada klienta; jawny null zostawia klienta bez opiekuna.
  const ownerId = data.ownerId === undefined ? user.id : data.ownerId;
  if (ownerId && !(await activeUserIds([ownerId])).has(ownerId)) {
    return fail(422, "Opiekun musi być aktywnym użytkownikiem");
  }

  const client = await prisma.client.create({
    data: { ...data, ownerId, nip: data.nip || null },
  });
  await audit(user.id, "CREATE", "client", client.id, { name: client.name });
  return ok(client, 201);
});
