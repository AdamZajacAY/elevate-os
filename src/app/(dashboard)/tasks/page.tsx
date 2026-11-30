import { prisma } from "@/lib/prisma";
import { requireModule } from "@/server/session";
import { canRead, projectScopeWhere, taskScopeWhere } from "@/lib/rbac";
import { TasksView } from "@/components/TasksView";
import { CRM_FILTER } from "@/lib/tasks";

export const metadata = { title: "Zadania — ELEVATE OS" };
export const dynamic = "force-dynamic";

export default async function TasksPage({
  searchParams,
}: {
  searchParams: Promise<{ widok?: string; projekt?: string }>;
}) {
  const user = await requireModule("tasks");
  const { widok, projekt } = await searchParams;

  // Jedna regula widocznosci dla zadan projektowych i sprzedazowych (CRM):
  // konsultant widzi zadania swoich projektow oraz te, przy ktorych pracuje.
  const scope = taskScopeWhere(user.role, user.id);
  const contextFilter =
    projekt === CRM_FILTER ? { projectId: null } : projekt ? { projectId: projekt } : {};

  const [tasks, projects, assignees] = await Promise.all([
    prisma.task.findMany({
      where: { AND: [scope, contextFilter] },
      // `select` zamiast `include`: widok nie uzywa `description`, a to pole
      // tekstowe bez limitu dlugosci na kazdym wierszu.
      select: {
        id: true,
        code: true,
        title: true,
        status: true,
        priority: true,
        dueDate: true,
        estimatedHours: true,
        actualHours: true,
        assigneeId: true,
        project: { select: { id: true, code: true, name: true } },
        client: { select: { id: true, name: true } },
        opportunity: { select: { title: true } },
        assignee: { select: { id: true, fullName: true } },
        expert: { select: { id: true, fullName: true } },
        collaborators: { select: { userId: true, user: { select: { fullName: true } } } },
      },
      orderBy: [{ position: "asc" }, { dueDate: "asc" }],
      take: 500,
    }),
    prisma.project.findMany({
      where: { ...projectScopeWhere(user.role, user.id), status: { not: "CLOSED" } },
      select: { id: true, code: true, name: true },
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
        title: t.title,
        status: t.status,
        priority: t.priority,
        dueDate: t.dueDate ? t.dueDate.toISOString() : null,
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
      }))}
      projects={projects}
      assignees={assignees}
      currentUserId={user.id}
      canOpenClients={canRead(user.role, "crm")}
      initialView={view}
      initialProjectId={projekt ?? ""}
    />
  );
}
