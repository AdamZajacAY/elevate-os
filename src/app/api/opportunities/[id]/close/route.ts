import { prisma } from "@/lib/prisma";
import { withAuth, parseBody, ok, fail } from "@/server/api";
import { opportunityCloseSchema } from "@/server/validators/schemas";
import { redactOpportunity } from "@/lib/redact";
import { canManageOpportunity } from "@/lib/rbac";
import { audit } from "@/server/services/audit";
import { nextCodes } from "@/server/services/counter";
import { instantiateChecklist } from "@/server/services/checklist";
import { notify } from "@/server/services/notifications";
import { SERVICE_TYPES } from "@/lib/domain";

type Ctx = { params: Promise<{ id: string }> };

/** Szansa zamknieta przez rownolegle zadanie — wycofuje transakcje. */
class AlreadyClosed extends Error {}

/**
 * Zamkniecie szansy sprzedazowej — wygrana albo przegrana, wraz z czynnikami decyzji.
 *
 * Osobna trasa, a nie zwykly PATCH, bo to operacja o innym ciezarze: wymaga
 * podania powodu i ustawia znacznik czasu. Dzieki temu odpowiedz na pytanie
 * "co domyka nasze oferty, a co je przewraca" opiera sie na danych, ktore
 * ktos musial swiadomie wpisac, a nie na pustym polu tekstowym.
 *
 * **Zakup zaklada projekt.** Wygrana od razu pojawia sie w Projektach jako
 * projekt "do uzupełnienia" (status Planowany, `needsSetup`), wypelniony tym,
 * co niesie szansa i karta klienta: nazwa, klient, typ uslugi, opiekun, wycena,
 * notatki. Terminow, budzetu i zespolu pipeline nie zna — te uzupelnia opiekun
 * projektu, a karta projektu pokazuje, czego jeszcze brakuje. Wczesniej wygrana
 * czekala na reczna konwersje i potrafila w niej utknac na tygodnie.
 */
export const POST = withAuth<Ctx>("crm", async (user, req, ctx) => {
  const { id } = await ctx.params;

  const opportunity = await prisma.opportunity.findUnique({
    where: { id },
    include: { client: { select: { id: true, name: true, status: true, ownerId: true } } },
  });
  // Rozstrzyga ten, kto prowadzi szanse — konsultant swoje i przy swoich klientach.
  if (!opportunity || !canManageOpportunity(user.role, user.id, opportunity)) {
    return fail(404, "Szansa nie istnieje");
  }
  if (opportunity.status !== "OPEN") {
    return fail(409, "Ta szansa jest już zamknięta");
  }

  const data = await parseBody(req, opportunityCloseSchema);
  const won = data.status === "WON";

  // Projekt powstaje tylko raz — szansa przekonwertowana wczesniej recznie go juz ma.
  const createsProject = won && !opportunity.convertedProjectId;

  const serviceType = opportunity.serviceType ?? data.serviceType ?? null;
  if (createsProject && (!serviceType || !(SERVICE_TYPES as readonly string[]).includes(serviceType))) {
    return fail(422, "Wskaż typ usługi — na jego podstawie powstanie projekt i jego checklista");
  }

  // Opiekun projektu: opiekun szansy, potem opiekun klienta — o ile konto jest
  // aktywne. Projekt przypisany do dezaktywowanej osoby nie mialby kto uzupelnic.
  let projectOwnerId = user.id;
  if (createsProject) {
    const candidates = [opportunity.ownerId, opportunity.client.ownerId].filter(
      (v): v is string => !!v,
    );
    if (candidates.length > 0) {
      const active = await prisma.user.findMany({
        where: { id: { in: candidates }, isActive: true },
        select: { id: true },
      });
      const activeIds = new Set(active.map((u) => u.id));
      projectOwnerId = candidates.find((c) => activeIds.has(c)) ?? user.id;
    }
  }

  let project: { id: string; code: string; name: string } | null = null;
  try {
    project = await prisma.$transaction(async (tx) => {
      // Warunek na status w samym zapisie: dwa klikniecia naraz nie zamkna
      // szansy dwa razy i nie zaloza dwoch projektow.
      const claimed = await tx.opportunity.updateMany({
        where: { id, status: "OPEN" },
        data: {
          status: data.status,
          // Czynniki trzymamy rozdzielnie: wygrana ma powody wygranej i nic wiecej.
          winFactors: won ? data.winFactors : [],
          lossFactors: won ? [] : data.lossFactors,
          decisionNote: data.decisionNote,
          closedAt: new Date(),
          // Zakup i odmowa to osobne etapy koncowe — szansa laduje w tym, ktory
          // odpowiada rozstrzygnieciu, i widac ja na tablicy bez czytania statusu.
          stage: won ? "ZAKUP" : "ODMOWA",
          // Typ uslugi wskazany przy zamknieciu trafia tez na szanse — analiza
          // sprzedazy per usluga w Cele i KPI nie gubi tej wygranej.
          ...(createsProject && !opportunity.serviceType ? { serviceType } : {}),
        },
      });
      if (claimed.count === 0) throw new AlreadyClosed();
      if (!createsProject) return null;

      const [code] = await nextCodes(tx, "PRJ", 1);
      const created = await tx.project.create({
        data: {
          code,
          name: opportunity.title,
          clientId: opportunity.clientId,
          serviceType: serviceType!,
          ownerId: projectOwnerId,
          // Etapy pipeline'u opisuja proces sprzedazy, nie faze realizacji.
          phase: "EXPLORE",
          // Planowany, nie "W realizacji": bez terminow i zespolu projekt jeszcze
          // nie ruszyl. Na realizacje przestawia go opiekun.
          status: "PLANNED",
          needsSetup: true,
          description: opportunity.notes,
          // Terminy zostaja puste swiadomie: `expectedCloseDate` szansy to data
          // decyzji klienta, a nie koniec projektu — przepisanie jej udawaloby wiedze.
          startDate: null,
          endDate: null,
          // Wycena z karty CRM staje sie wycena i wartoscia umowy projektu.
          quotedValue: opportunity.value,
          contractValue: opportunity.value,
        },
        select: { id: true, code: true, name: true },
      });

      await tx.opportunity.update({ where: { id }, data: { convertedProjectId: created.id } });

      // Prospekt, ktory kupil, przestaje byc prospektem.
      if (opportunity.client.status === "PROSPEKT") {
        await tx.client.update({ where: { id: opportunity.clientId }, data: { status: "AKTYWNY" } });
      }
      return created;
    });
  } catch (err) {
    if (err instanceof AlreadyClosed) return fail(409, "Ta szansa jest już zamknięta");
    throw err;
  }

  await audit(user.id, "CLOSE", "opportunity", id, {
    status: data.status,
    factors: won ? data.winFactors : data.lossFactors,
    ...(project ? { projectId: project.id } : {}),
  });

  if (project) {
    const checklistItems = await instantiateChecklist(project.id, serviceType!);
    await audit(user.id, "CREATE", "project", project.id, {
      code: project.code,
      fromOpportunity: id,
      checklistItems,
    });
    // Opiekun projektu dowiaduje sie, ze cos na niego czeka — chyba ze sam zamknal szanse.
    if (projectOwnerId !== user.id) {
      await notify({
        userId: projectOwnerId,
        kind: "PROJEKT_DO_UZUPELNIENIA",
        title: `Nowy projekt do uzupełnienia: ${project.code} ${project.name}`,
        body: `Wygrana u klienta ${opportunity.client.name}. Uzupełnij terminy, zespół i budżet.`,
        link: `/projects/${project.id}`,
      });
    }
  }

  const closed = await prisma.opportunity.findUniqueOrThrow({ where: { id } });
  return ok({
    ...redactOpportunity(user.role, user.id, closed, opportunity.client.ownerId),
    createdProject: project,
  });
});
