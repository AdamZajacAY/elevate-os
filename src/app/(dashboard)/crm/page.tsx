import { prisma } from "@/lib/prisma";
import { requireModule } from "@/server/session";
import { canSeeFinancials, isAdmin } from "@/lib/rbac";
import { isOverdue } from "@/lib/tasks";
import { CrmTabs } from "@/components/crm/CrmTabs";

export const metadata = { title: "CRM — ELEVATE OS" };
export const dynamic = "force-dynamic";

export default async function CrmPage({
  searchParams,
}: {
  searchParams: Promise<{ zakladka?: string }>;
}) {
  const user = await requireModule("crm");
  const { zakladka } = await searchParams;

  const [clients, opportunities, owners] = await Promise.all([
    prisma.client.findMany({
      include: {
        _count: { select: { contacts: true, projects: true, opportunities: true } },
        owner: { select: { fullName: true } },
        tasks: { where: { status: { not: "DONE" } }, select: { dueDate: true, status: true } },
      },
      orderBy: { name: "asc" },
    }),
    prisma.opportunity.findMany({
      include: {
        client: { select: { id: true, name: true, segment: true, ownerId: true } },
        owner: { select: { id: true, fullName: true } },
        tasks: { where: { status: { not: "DONE" } }, select: { dueDate: true, status: true } },
      },
      orderBy: [{ expectedCloseDate: "asc" }],
    }),
    prisma.user.findMany({
      where: { isActive: true },
      select: { id: true, fullName: true },
      orderBy: { fullName: "asc" },
    }),
  ]);

  const showMoney = canSeeFinancials(user.role);

  // Projekty z wygranych, ktore wciaz czekaja na uzupelnienie — karta szansy
  // w kolumnie Zakup linkuje do nich z wyraznym oznaczeniem.
  const convertedIds = opportunities
    .map((o) => o.convertedProjectId)
    .filter((v): v is string => !!v);
  const pendingSetup = new Set(
    convertedIds.length === 0
      ? []
      : (
          await prisma.project.findMany({
            where: { id: { in: convertedIds }, needsSetup: true },
            select: { id: true },
          })
        ).map((p) => p.id),
  );

  return (
    <CrmTabs
      initialTab={zakladka === "pipeline" ? "pipeline" : "klienci"}
      canConvert={user.role !== "CONSULTANT"}
      canDelete={user.role === "ADMIN"}
      showMoney={showMoney}
      owners={owners}
      currentUser={{ id: user.id, isAdmin: isAdmin(user.role) }}
      clients={clients.map((c) => ({
        id: c.id,
        name: c.name,
        industry: c.industry,
        segment: c.segment,
        status: c.status,
        city: c.city,
        nip: c.nip,
        lastContactAt: c.lastContactAt ? c.lastContactAt.toISOString() : null,
        contacts: c._count.contacts,
        projects: c._count.projects,
        opportunities: c._count.opportunities,
        ownerName: c.owner?.fullName ?? null,
        openTasks: c.tasks.length,
        overdueTasks: c.tasks.filter((t) => isOverdue(t.dueDate, t.status)).length,
      }))}
      opportunities={opportunities.map((o) => ({
        id: o.id,
        title: o.title,
        stage: o.stage,
        status: o.status,
        serviceType: o.serviceType,
        value: showMoney ? o.value : null,
        probability: o.probability,
        expectedCloseDate: o.expectedCloseDate ? o.expectedCloseDate.toISOString() : null,
        convertedProjectId: o.convertedProjectId,
        projectNeedsSetup: !!o.convertedProjectId && pendingSetup.has(o.convertedProjectId),
        winFactors: o.winFactors,
        lossFactors: o.lossFactors,
        decisionNote: o.decisionNote,
        clientId: o.client.id,
        clientName: o.client.name,
        ownerId: o.ownerId,
        ownerName: o.owner?.fullName ?? null,
        source: o.source,
        leadDate: (o.leadDate ?? o.createdAt).toISOString(),
        notes: o.notes,
        clientOwnerId: o.client.ownerId,
        openTasks: o.tasks.length,
        overdueTasks: o.tasks.filter((t) => isOverdue(t.dueDate, t.status)).length,
      }))}
    />
  );
}
