import { prisma } from "@/lib/prisma";
import { withAuth, parseBody, ok, fail } from "@/server/api";
import { meetingNoteCreateSchema } from "@/server/validators/schemas";
import { canViewProject, canViewClient } from "@/server/access";
import { clientScopeWhere, hasFullCrm, projectScopeWhere } from "@/lib/rbac";
import { audit } from "@/server/services/audit";

export const GET = withAuth("projects", async (user, req) => {
  const url = new URL(req.url);
  const projectId = url.searchParams.get("projectId");
  const clientId = url.searchParams.get("clientId");

  // Filtr po id nie moze zdejmowac zawezenia rolą — wczesniej podanie
  // `?projectId=` albo `?clientId=` omijalo je calkowicie i oddawalo notatki
  // z projektow i klientow, ktorych uzytkownik nie widzi.
  if (projectId && !(await canViewProject(user.id, user.role, projectId))) {
    return fail(404, "Projekt nie istnieje");
  }
  if (clientId && !(await canViewClient(user.id, user.role, clientId))) {
    return fail(404, "Klient nie istnieje");
  }

  const notes = await prisma.meetingNote.findMany({
    where: {
      ...(projectId ? { projectId } : {}),
      ...(clientId ? { clientId } : {}),
      // Konsultant przy kliencie, ktorego nie jest opiekunem (widzi go przez
      // swoja szanse), dostaje tylko wlasne notatki — jak na karcie klienta.
      ...(clientId && !hasFullCrm(user.role)
        ? { OR: [{ authorId: user.id }, { client: { ownerId: user.id } }] }
        : {}),
      // Bez jawnego filtra ograniczamy sie do projektow w zakresie roli; notatki
      // klienta (bez projektu) sa czescia CRM — konsultant widzi te przy swoich klientach
      // i wlasne.
      ...(projectId || clientId
        ? {}
        : {
            OR: [
              { project: projectScopeWhere(user.role, user.id) },
              hasFullCrm(user.role)
                ? { projectId: null }
                : {
                    projectId: null,
                    client: clientScopeWhere(user.role, user.id),
                    OR: [{ authorId: user.id }, { client: { ownerId: user.id } }],
                  },
            ],
          }),
    },
    include: {
      author: { select: { fullName: true } },
      project: { select: { id: true, code: true, name: true } },
      client: { select: { id: true, name: true } },
      items: { orderBy: { position: "asc" }, include: { task: { select: { id: true, code: true } } } },
    },
    orderBy: { meetingDate: "desc" },
  });

  return ok(notes);
});

export const POST = withAuth("projects", async (user, req) => {
  const data = await parseBody(req, meetingNoteCreateSchema);

  // Notatke dopisuje sie tylko tam, gdzie sie siega — samo istnienie projektu
  // albo klienta pozwalalo dopisac notatke do cudzego.
  if (data.projectId && !(await canViewProject(user.id, user.role, data.projectId))) {
    return fail(422, "Wskazany projekt nie istnieje");
  }
  if (data.clientId && !(await canViewClient(user.id, user.role, data.clientId))) {
    return fail(422, "Wskazany klient nie istnieje");
  }

  const note = await prisma.$transaction(async (tx) => {
    const created = await tx.meetingNote.create({
      data: {
        title: data.title,
        meetingDate: data.meetingDate,
        projectId: data.projectId ?? null,
        clientId: data.clientId ?? null,
        content: data.content,
        attendees: data.attendees,
        authorId: user.id,
        items: {
          create: data.items.map((content, index) => ({ content, position: index })),
        },
      },
      include: { items: { orderBy: { position: "asc" } } },
    });

    // Spotkanie z klientem to kontakt — data ostatniego kontaktu przesuwa sie sama,
    // inaczej przypomnienie o ciszy odpalaloby mimo odbytej rozmowy.
    if (data.clientId) {
      await tx.client.update({
        where: { id: data.clientId },
        data: { lastContactAt: data.meetingDate },
      });
    }

    return created;
  });

  await audit(user.id, "CREATE", "meetingNote", note.id, { items: note.items.length });
  return ok(note, 201);
});
