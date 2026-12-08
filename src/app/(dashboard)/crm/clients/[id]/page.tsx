import Link from "next/link";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { requireModule } from "@/server/session";
import {
  canAssignCrmOwner,
  canEditClientAgreements,
  canManageClient,
  canSeeFinancials,
  canSeeOpportunityValue,
  clientScopeWhere,
  hasFullCrm,
  isAdmin,
  opportunityScopeWhere,
  projectScopeWhere,
  taskScopeWhere,
} from "@/lib/rbac";
import { Card, CardHeader, StatTile, RedactedValue } from "@/components/ui/Card";
import { Pill, ragTone } from "@/components/ui/Pill";
import { EmptyState } from "@/components/ui/EmptyState";
import { ClientContacts } from "@/components/crm/ClientContacts";
import { MeetingNotes } from "@/components/projects/MeetingNotes";
import { EditClientButton } from "@/components/crm/EditClientButton";
import { ClientTasks } from "@/components/crm/ClientTasks";
import { ClientAgreements } from "@/components/crm/ClientAgreements";
import { selfServiceCrmAssignees, isOverdue } from "@/lib/tasks";
import {
  CLIENT_SEGMENT_LABEL,
  CLIENT_STATUS_LABEL,
  OPPORTUNITY_STAGE_LABEL,
  PHASE_LABEL,
  PROJECT_STATUS_LABEL,
  labelOf,
} from "@/lib/domain";
import { formatMoney, formatDate } from "@/lib/format";
import { describeRecurrence, ruleFromRow } from "@/lib/recurrence";

export const dynamic = "force-dynamic";

export default async function ClientDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const user = await requireModule("crm");
  const { id } = await params;

  // Konsultant otwiera tylko swoich klientow i tych, u ktorych prowadzi szanse;
  // przy nich widzi szanse, zadania i projekty ze swojego zakresu.
  const client = await prisma.client.findFirst({
    where: { id, ...clientScopeWhere(user.role, user.id) },
    include: {
      contacts: { orderBy: [{ isPrimary: "desc" }, { fullName: "asc" }] },
      projects: { where: projectScopeWhere(user.role, user.id), orderBy: { createdAt: "desc" } },
      owner: { select: { id: true, fullName: true, isActive: true } },
      opportunities: {
        where: opportunityScopeWhere(user.role, user.id),
        include: { owner: { select: { fullName: true } } },
        orderBy: { createdAt: "desc" },
      },
      // Zadania sprzedazowe — klienta ogolnie i wszystkich jego szans (w zakresie roli).
      tasks: {
        where: taskScopeWhere(user.role, user.id),
        select: {
          id: true,
          code: true,
          kind: true,
          title: true,
          status: true,
          priority: true,
          startAt: true,
          dueDate: true,
          hasTime: true,
          location: true,
          contact: { select: { fullName: true } },
          opportunityId: true,
          opportunity: { select: { title: true } },
          assignee: { select: { fullName: true } },
          collaborators: { select: { user: { select: { fullName: true } } } },
          seriesId: true,
          series: {
            select: {
              frequency: true,
              interval: true,
              weekdays: true,
              until: true,
              count: true,
              anchorDate: true,
            },
          },
        },
        orderBy: [{ dueDate: "asc" }, { createdAt: "asc" }],
      },
      meetingNotes: {
        // Konsultant przy cudzym kliencie (widocznym przez swoja szanse) — tylko wlasne notatki.
        where: hasFullCrm(user.role)
          ? {}
          : { OR: [{ authorId: user.id }, { client: { ownerId: user.id } }] },
        include: {
          author: { select: { fullName: true } },
          items: {
            orderBy: { position: "asc" },
            include: { task: { select: { id: true, code: true } } },
          },
        },
        orderBy: { meetingDate: "desc" },
      },
    },
  });
  if (!client) notFound();

  const [teamMembers, openProjects] = await Promise.all([
    prisma.user.findMany({
      where: { isActive: true },
      select: { id: true, fullName: true },
      orderBy: { fullName: "asc" },
    }),
    prisma.project.findMany({
      where: { status: { not: "CLOSED" }, ...projectScopeWhere(user.role, user.id) },
      select: { id: true, code: true, name: true },
      orderBy: { code: "asc" },
    }),
  ]);

  const showMoney = canSeeFinancials(user.role);
  const canManage = canManageClient(user.role, user.id, client);
  // Wycena szansy: role finansowe zawsze, konsultant przy szansach, ktore prowadzi.
  const seesValue = (o: { ownerId: string | null }) =>
    canSeeOpportunityValue(user.role, user.id, { ownerId: o.ownerId, client: { ownerId: client.ownerId } });
  const activeIds = new Set(teamMembers.map((m) => m.id));
  // Zadanie z notatki: bez uprawnien administratora — siebie albo opiekuna klienta.
  const crmAssigneeIds = isAdmin(user.role)
    ? undefined
    : selfServiceCrmAssignees({ clientOwnerId: client.ownerId }, user.id, (id) => activeIds.has(id));
  const openTasksByOpportunity = new Map<string, { open: number; overdue: number }>();
  for (const t of client.tasks) {
    if (!t.opportunityId || t.status === "DONE") continue;
    const agg = openTasksByOpportunity.get(t.opportunityId) ?? { open: 0, overdue: 0 };
    agg.open += 1;
    if (isOverdue(t.dueDate, t.status)) agg.overdue += 1;
    openTasksByOpportunity.set(t.opportunityId, agg);
  }
  const activeProjects = client.projects.filter((p) => p.status !== "CLOSED").length;
  const openOpportunities = client.opportunities.filter((o) => o.status === "OPEN");
  // Wartosc dotychczasowej wspolpracy — suma umow wszystkich projektow klienta.
  const lifetimeValue = client.projects.reduce((sum, p) => sum + (p.contractValue ?? 0), 0);
  const pipelineValue = openOpportunities.reduce((sum, o) => sum + (seesValue(o) ? (o.value ?? 0) : 0), 0);
  const showPipelineValue = showMoney || openOpportunities.every(seesValue);

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2.5">
            <Pill tone="accent">{labelOf(CLIENT_STATUS_LABEL, client.status)}</Pill>
            <Pill>{labelOf(CLIENT_SEGMENT_LABEL, client.segment)}</Pill>
            {client.nip && (
              <span className="font-mono text-[11px] text-muted">NIP {client.nip}</span>
            )}
          </div>
          <h1 className="mt-2 font-display text-[28px] font-black leading-tight tracking-tight text-ink">
            {client.name}
          </h1>
          <p className="mt-1 text-[13.5px] text-ink-soft">
            {[client.industry, client.city].filter(Boolean).join(" · ") || "Brak danych branżowych"}
            {" · ostatni kontakt "}
            {formatDate(client.lastContactAt)}
            {" · opiekun: "}
            <span className="font-semibold text-ink">
              {client.owner
                ? `${client.owner.fullName}${client.owner.isActive ? "" : " (konto nieaktywne)"}`
                : "brak"}
            </span>
          </p>
          {/* key: po zmianie przez kogos innego odswiezenie strony podmienia stan kontrolki */}
          <ClientAgreements
            key={`${client.contractStatus}|${client.ndaStatus}`}
            clientId={client.id}
            contractStatus={client.contractStatus}
            ndaStatus={client.ndaStatus}
            canEdit={canEditClientAgreements(user.role, user.id, client.ownerId)}
          />
        </div>
        <div className="flex shrink-0 items-center gap-2.5">
          {canManage && (
          <EditClientButton
            client={{
              id: client.id,
              name: client.name,
              industry: client.industry,
              segment: client.segment,
              status: client.status,
              nip: client.nip,
              city: client.city,
              website: client.website,
              notes: client.notes,
              ownerId: client.ownerId,
            }}
            owners={teamMembers}
            currentUserId={user.id}
            canAssignOwner={canAssignCrmOwner(user.role)}
          />
          )}
          <Link
            href="/crm"
            className="rounded-lg border border-border px-3.5 py-1.5 text-[13px] font-semibold text-ink-soft hover:bg-surface-2"
          >
            ← CRM
          </Link>
        </div>
      </header>

      <div className="grid grid-cols-2 gap-3.5 lg:grid-cols-4">
        <StatTile label="Projekty" value={String(client.projects.length)} hint={`${activeProjects} aktywnych`} />
        <StatTile label="Otwarte szanse" value={String(openOpportunities.length)} tone="accent" />
        <StatTile
          label="Wartość współpracy"
          hint="suma umów"
          value={showMoney ? (formatMoney(lifetimeValue) ?? "—") : <RedactedValue />}
        />
        <StatTile
          label="Pipeline"
          hint="otwarte szanse"
          tone="accent"
          value={showPipelineValue ? (formatMoney(pipelineValue) ?? "—") : <RedactedValue />}
        />
      </div>

      {/* minmax(0,1fr): bez tego kolumna na telefonie rosla do szerokosci najdluzszego maila */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <ClientContacts clientId={client.id} contacts={client.contacts} canEdit={canManage} />

        <Card>
          <CardHeader
            title="Szanse sprzedażowe"
            subtitle="Pipeline tego klienta"
            action={
              <Link href="/crm?zakladka=pipeline" className="text-[12.5px] font-semibold text-accent">
                Cały pipeline →
              </Link>
            }
          />
          <div className="p-3">
            {client.opportunities.length === 0 ? (
              <EmptyState title="Brak szans sprzedażowych" />
            ) : (
              <ul className="space-y-1">
                {client.opportunities.map((o) => (
                  <li key={o.id} className="rounded-xl px-2.5 py-2 hover:bg-surface-2">
                    <div className="flex items-center gap-2.5">
                      <span className="min-w-0 flex-1 truncate text-[13.5px] text-ink">
                        {o.title}
                      </span>
                      <Pill
                        tone={o.status === "WON" ? "good" : o.status === "LOST" ? "crit" : "accent"}
                      >
                        {o.status === "WON" ? "Wygrana" : o.status === "LOST" ? "Przegrana" : "Otwarta"}
                      </Pill>
                    </div>
                    <div className="mt-0.5 flex items-center justify-between text-[11.5px] text-muted">
                      <span>{labelOf(OPPORTUNITY_STAGE_LABEL, o.stage)}</span>
                      <span className="font-mono">
                        {seesValue(o) ? (formatMoney(o.value) ?? "—") : "——"} · {o.probability}%
                      </span>
                    </div>
                    {(() => {
                      const agg = openTasksByOpportunity.get(o.id);
                      if (!agg) return null;
                      return (
                        <p className="mt-0.5 text-[11.5px] text-muted">
                          {agg.open} {agg.open === 1 ? "otwarte zadanie" : "otwarte zadania"}
                          {agg.overdue > 0 && (
                            <span className="font-semibold text-crit"> · {agg.overdue} po terminie</span>
                          )}
                        </p>
                      );
                    })()}
                    {o.convertedProjectId && (
                      <Link
                        href={`/projects/${o.convertedProjectId}`}
                        className="mt-0.5 inline-block font-mono text-[11px] text-accent"
                      >
                        {client.projects.find((p) => p.id === o.convertedProjectId)?.needsSetup
                          ? "→ projekt do uzupełnienia"
                          : "→ przekonwertowana w projekt"}
                      </Link>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </div>
        </Card>
      </div>

      <ClientTasks
        tasks={client.tasks.map((t) => ({
          id: t.id,
          code: t.code,
          kind: t.kind,
          title: t.title,
          status: t.status,
          priority: t.priority,
          startAt: t.startAt ? t.startAt.toISOString() : null,
          dueDate: t.dueDate ? t.dueDate.toISOString() : null,
          hasTime: t.hasTime,
          location: t.location,
          contactName: t.contact?.fullName ?? null,
          assigneeName: t.assignee?.fullName ?? null,
          collaboratorNames: t.collaborators.map((c) => c.user.fullName),
          opportunityId: t.opportunityId,
          opportunityTitle: t.opportunity?.title ?? null,
          seriesId: t.seriesId,
          seriesLabel: t.series
            ? describeRecurrence(ruleFromRow(t.series), t.series.anchorDate.toISOString().slice(0, 10))
            : null,
        }))}
        context={{
          clientId: client.id,
          clientName: client.name,
          clientOwnerId: client.ownerId,
          // Konsultant przy cudzym kliencie zaklada zadania tylko przy swojej szansie.
          allowGeneral: canManage,
          // Zadanie zaklada sie przy otwartej sprzedazy — zamknieta szansa ma juz swoj wynik.
          opportunities: openOpportunities.map((o) => ({
            id: o.id,
            title: o.title,
            ownerId: o.ownerId,
          })),
          // Z kim spotkanie / call — bez zanonimizowanych kontaktow.
          contacts: client.contacts
            .filter((c) => !c.anonymizedAt)
            .map((c) => ({
              id: c.id,
              fullName: c.fullName,
              position: c.position,
              phone: c.phone,
              email: c.email,
            })),
        }}
        users={teamMembers}
        currentUser={{ id: user.id, isAdmin: isAdmin(user.role) }}
      />

      {/* Notatka klienta nie ma projektu — punkt trafia do projektu albo jako zadanie CRM */}
      <MeetingNotes
        clientId={client.id}
        teamMembers={teamMembers}
        projects={openProjects}
        crmAssigneeIds={crmAssigneeIds}
        notes={client.meetingNotes.map((n) => ({
          id: n.id,
          title: n.title,
          meetingDate: n.meetingDate.toISOString(),
          content: n.content,
          attendees: n.attendees,
          authorName: n.author?.fullName ?? "—",
          items: n.items.map((i) => ({
            id: i.id,
            content: i.content,
            taskId: i.task?.id ?? null,
            taskCode: i.task?.code ?? null,
          })),
        }))}
      />

      <Card>
        <CardHeader
          title="Historia projektów"
          subtitle="Jeden klient, wiele projektów w czasie — pełna historia w jednym miejscu"
        />
        <div className="overflow-x-auto">
          {client.projects.length === 0 ? (
            <div className="p-5">
              <EmptyState
                title="Brak projektów"
                hint="Projekt powstanie sam, gdy szansa tego klienta zostanie zamknięta na Zakup."
              />
            </div>
          ) : (
            <table className="w-full min-w-[720px] text-[13px]">
              <thead>
                <tr className="border-b border-border bg-surface-2 text-left font-mono text-[10.5px] uppercase tracking-wider text-muted">
                  <th className="px-4 py-2.5">Kod</th>
                  <th className="px-4 py-2.5">Projekt</th>
                  <th className="px-4 py-2.5">Faza</th>
                  <th className="px-4 py-2.5">Status</th>
                  <th className="px-4 py-2.5">RAG</th>
                  <th className="px-4 py-2.5">Okres</th>
                  <th className="px-4 py-2.5 text-right">Wartość</th>
                </tr>
              </thead>
              <tbody>
                {client.projects.map((p) => (
                  <tr key={p.id} className="border-b border-border last:border-0 hover:bg-surface-2">
                    <td className="px-4 py-2.5 font-mono text-[11.5px] text-accent">
                      <Link href={`/projects/${p.id}`}>{p.code}</Link>
                    </td>
                    <td className="px-4 py-2.5 text-ink">
                      <Link href={`/projects/${p.id}`}>{p.name}</Link>
                      {p.needsSetup && (
                        <span className="ml-2">
                          <Pill tone="warn">do uzupełnienia</Pill>
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-2.5 text-ink-soft">{labelOf(PHASE_LABEL, p.phase)}</td>
                    <td className="px-4 py-2.5 text-ink-soft">
                      {labelOf(PROJECT_STATUS_LABEL, p.status)}
                    </td>
                    <td className="px-4 py-2.5">
                      <Pill tone={ragTone(p.ragStatus)} dot>
                        {p.ragStatus}
                      </Pill>
                    </td>
                    <td className="px-4 py-2.5 font-mono text-[11px] text-muted">
                      {formatDate(p.startDate)} → {formatDate(p.endDate)}
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono text-[12px] text-ink">
                      {showMoney ? (formatMoney(p.contractValue) ?? "—") : <RedactedValue />}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </Card>
    </div>
  );
}
