import { prisma } from "@/lib/prisma";
import { requireModule } from "@/server/session";
import {
  canRead,
  clientScopeWhere,
  hasFullCrm,
  projectScopeWhere,
  taskScopeWhere,
} from "@/lib/rbac";
import { TasksView } from "@/components/TasksView";
import { CRM_FILTER } from "@/lib/tasks";
import { TASK_KINDS } from "@/lib/domain";
import { describeRecurrence, ruleFromRow } from "@/lib/recurrence";

export const metadata = { title: "Zadania — ELEVATE OS" };
export const dynamic = "force-dynamic";

export default async function TasksPage({
  searchParams,
}: {
  searchParams: Promise<{ widok?: string; projekt?: string; rodzaj?: string }>;
}) {
  const user = await requireModule("tasks");
  const { widok, projekt, rodzaj } = await searchParams;

  // Jedna regula widocznosci dla zadan projektowych i sprzedazowych (CRM):
  // konsultant widzi zadania swoich projektow oraz te, przy ktorych pracuje.
  const scope = taskScopeWhere(user.role, user.id);
  const contextFilter =
    projekt === CRM_FILTER ? { projectId: null } : projekt ? { projectId: projekt } : {};

  // Linki do kart klientow: pelny CRM — wszystkie; konsultant — tylko klienci z jego zakresu.
  const clientLinks: boolean | string[] = !canRead(user.role, "crm")
    ? false
    : hasFullCrm(user.role)
      ? true
      : (
          await prisma.client.findMany({
            where: clientScopeWhere(user.role, user.id),
            select: { id: true },
          })
        ).map((c) => c.id);

  const [tasks, projects, assignees] = await Promise.all([
    prisma.task.findMany({
      where: { AND: [scope, contextFilter] },
      // `select` zamiast `include`: widok nie uzywa `description`, a to pole
      // tekstowe bez limitu dlugosci na kazdym wierszu.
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
        estimatedHours: true,
        actualHours: true,
        assigneeId: true,
        project: { select: { id: true, code: true, name: true } },
        client: { select: { id: true, name: true } },
        opportunity: { select: { title: true } },
        assignee: { select: { id: true, fullName: true } },
        expert: { select: { id: true, fullName: true } },
        collaborators: { select: { userId: true, user: { select: { fullName: true } } } },
        seriesId: true,
        series: {
          select: {
            frequency: true,
            interval: true,
            weekdays: true,
            until: true,
            count: true,
            anchorDate: true,
            endedAt: true,
          },
        },
      },
      orderBy: [{ position: "asc" }, { dueDate: "asc" }],
      take: 500,
    }),
    prisma.project.findMany({
      where: { ...projectScopeWhere(user.role, user.id), status: { not: "CLOSED" } },
      select: {
        id: true,
        code: true,
        name: true,
        stages: {
          select: { id: true, name: true },
          orderBy: [{ position: "asc" }, { startDate: "asc" }],
        },
      },
      orderBy: { name: "asc" },
    }),
    prisma.user.findMany({
      where: { isActive: true },
      select: { id: true, fullName: true },
      orderBy: { fullName: "asc" },
    }),
  ]);

  const view = widok === "moje" ? "moje" : widok === "lista" ? "lista" : "kanban";

  return (
    <TasksView
      tasks={tasks.map((t) => ({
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
        estimatedHours: t.estimatedHours,
        actualHours: t.actualHours,
        assigneeId: t.assigneeId,
        assigneeName: t.assignee?.fullName ?? t.expert?.fullName ?? null,
        projectId: t.project?.id ?? null,
        projectCode: t.project?.code ?? null,
        projectName: t.project?.name ?? null,
        clientId: t.client?.id ?? null,
        clientName: t.client?.name ?? null,
        opportunityTitle: t.opportunity?.title ?? null,
        collaboratorIds: t.collaborators.map((c) => c.userId),
        collaboratorNames: t.collaborators.map((c) => c.user.fullName),
        seriesId: t.seriesId,
        seriesLabel: t.series
          ? describeRecurrence(ruleFromRow(t.series), t.series.anchorDate.toISOString().slice(0, 10))
          : null,
      }))}
      projects={projects}
      assignees={assignees}
      currentUserId={user.id}
      canOpenClients={clientLinks}
      initialView={view}
      initialProjectId={projekt ?? ""}
      initialKind={rodzaj && (TASK_KINDS as readonly string[]).includes(rodzaj) ? rodzaj : ""}
    />
  );
}
