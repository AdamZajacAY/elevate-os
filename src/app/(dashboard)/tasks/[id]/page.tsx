import Link from "next/link";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { requireModule } from "@/server/session";
import { canRead, taskScopeWhere } from "@/lib/rbac";
import { taskPermissions } from "@/server/access";
import { Card, CardHeader, StatTile } from "@/components/ui/Card";
import { Pill, priorityTone } from "@/components/ui/Pill";
import { TaskComments } from "@/components/tasks/TaskComments";
import { TimeLogger } from "@/components/tasks/TimeLogger";
import { EditTaskButton } from "@/components/tasks/EditTaskButton";
import { TaskCollaborators } from "@/components/tasks/TaskCollaborators";
import { OverdueBadge } from "@/components/tasks/Overdue";
import { TASK_STATUS_LABEL, PRIORITY_LABEL, PHASE_LABEL, labelOf } from "@/lib/domain";
import { formatDate, formatHours, daysUntil } from "@/lib/format";
import { isOverdue } from "@/lib/tasks";

export const dynamic = "force-dynamic";

export default async function TaskDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireModule("tasks");
  const { id } = await params;

  // Ta sama regula widocznosci co tablica zadan: projekt, przypisanie, wspolpraca.
  const task = await prisma.task.findFirst({
    where: { id, ...taskScopeWhere(user.role, user.id) },
    include: {
      project: {
        select: { id: true, code: true, name: true, phase: true, ownerId: true },
      },
      client: { select: { id: true, name: true } },
      opportunity: { select: { id: true, title: true } },
      createdBy: { select: { fullName: true } },
      stage: { select: { id: true, name: true } },
      assignee: { select: { id: true, fullName: true } },
      expert: { select: { id: true, fullName: true, specialty: true } },
      collaborators: {
        select: { userId: true, user: { select: { id: true, fullName: true } } },
        orderBy: { createdAt: "asc" },
      },
      comments: {
        include: { author: { select: { id: true, fullName: true } } },
        orderBy: { createdAt: "asc" },
      },
      timeLogs: {
        include: { user: { select: { fullName: true } } },
        orderBy: { workDate: "desc" },
      },
    },
  });
  if (!task) notFound();

  const perm = taskPermissions(user.id, user.role, task);
  const crm = task.projectId === null;
  const canOpenClient = canRead(user.role, "crm");

  const teamMembers = await prisma.user.findMany({
    where: { isActive: true },
    select: { id: true, fullName: true },
    orderBy: { fullName: "asc" },
  });
  const statusLabel = labelOf(TASK_STATUS_LABEL, task.status);

  const days = daysUntil(task.dueDate);
  const overdue = isOverdue(task.dueDate, task.status);

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2.5">
            <span className="font-mono text-[11.5px] text-accent">{task.code}</span>
            {crm && <Pill tone="accent">Sprzedaż · CRM</Pill>}
            <Pill tone={task.status === "DONE" ? "good" : "accent"}>{statusLabel}</Pill>
            <Pill tone={priorityTone(task.priority)}>
              {labelOf(PRIORITY_LABEL, task.priority)}
            </Pill>
            {overdue && <OverdueBadge dueDate={task.dueDate} />}
          </div>
          <h1 className="mt-2 font-display text-[26px] font-black leading-tight tracking-tight text-ink">
            {task.title}
          </h1>
          <p className="mt-1 text-[13.5px] text-ink-soft">
            {task.project ? (
              <>
                <Link href={`/projects/${task.project.id}`} className="text-accent hover:underline">
                  {task.project.code} · {task.project.name}
                </Link>
                {" · "}
                {labelOf(PHASE_LABEL, task.project.phase)}
                {task.stage ? ` · etap: ${task.stage.name}` : ""}
              </>
            ) : (
              <>
                {"Klient: "}
                {canOpenClient && task.client ? (
                  <Link href={`/crm/clients/${task.client.id}`} className="text-accent hover:underline">
                    {task.client.name}
                  </Link>
                ) : (
                  <span className="text-ink">{task.client?.name ?? "—"}</span>
                )}
                {task.opportunity && ` · szansa: ${task.opportunity.title}`}
              </>
            )}
            {task.createdBy && ` · zlecił(a): ${task.createdBy.fullName}`}
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-2.5">
          {perm.canWrite && (
            <EditTaskButton
              assignees={teamMembers}
              canDelete={perm.canDelete}
              canReassign={perm.canReassign}
              isCrm={crm}
              task={{
                id: task.id,
                code: task.code,
                title: task.title,
                description: task.description,
                status: task.status,
                priority: task.priority,
                assigneeId: task.assigneeId,
                assigneeName: task.assignee?.fullName ?? null,
                estimatedHours: task.estimatedHours,
                dueDate: task.dueDate?.toISOString() ?? null,
              }}
            />
          )}
          <Link
            href={crm && canOpenClient && task.client ? `/crm/clients/${task.client.id}` : "/tasks"}
            className="rounded-lg border border-border px-3.5 py-1.5 text-[13px] font-semibold text-ink-soft hover:bg-surface-2"
          >
            {crm && canOpenClient && task.client ? "← Klient" : "← Zadania"}
          </Link>
        </div>
      </header>

      {overdue && (
        <p className="task-overdue task-overdue-bar rounded-xl border border-crit px-4 py-3 text-[13.5px] text-crit">
          <strong className="font-semibold">Zadanie po terminie</strong> — termin minął{" "}
          {formatDate(task.dueDate)}. Zamknij je albo uzgodnij nowy termin.
        </p>
      )}

      <div className="grid grid-cols-2 gap-3.5 lg:grid-cols-4">
        <StatTile
          label="Wykonawca"
          value={task.assignee?.fullName ?? task.expert?.fullName ?? "nieprzypisane"}
          hint={task.expert ? `ekspert · ${task.expert.specialty}` : undefined}
        />
        <StatTile
          label="Termin"
          value={formatDate(task.dueDate)}
          hint={days === null ? undefined : days < 0 ? `${-days} dni po terminie` : `za ${days} dni`}
          tone={overdue ? "crit" : days !== null && days <= 3 ? "warn" : "ink"}
        />
        {crm ? (
          <StatTile
            label="Współpracownicy"
            value={String(task.collaborators.length)}
            hint={task.collaborators.length === 0 ? "tylko wykonawca" : undefined}
          />
        ) : (
          <StatTile
            label="Godziny"
            value={formatHours(task.actualHours)}
            hint={task.estimatedHours ? `szacowane ${formatHours(task.estimatedHours)}` : "bez szacunku"}
            tone={task.estimatedHours && task.actualHours > task.estimatedHours ? "warn" : "ink"}
          />
        )}
        <StatTile label="Komentarze" value={String(task.comments.length)} />
      </div>

      {task.description && (
        <Card>
          <CardHeader title="Opis" />
          <p className="whitespace-pre-wrap px-5 py-4 text-[13.5px] text-ink-soft">
            {task.description}
          </p>
        </Card>
      )}

      <div className="grid gap-5 lg:grid-cols-[1.4fr_1fr]">
        <TaskComments
          taskId={task.id}
          currentUserId={user.id}
          isAdmin={user.role === "ADMIN"}
          teamMembers={teamMembers}
          comments={task.comments.map((c) => ({
            id: c.id,
            body: c.body,
            authorId: c.author.id,
            authorName: c.author.fullName,
            createdAt: c.createdAt.toISOString(),
          }))}
        />

        <div className="space-y-5">
          <TaskCollaborators
            taskId={task.id}
            assigneeId={task.assigneeId}
            collaborators={task.collaborators.map((c) => c.user)}
            users={teamMembers}
            currentUserId={user.id}
            canManage={perm.canManageCollaborators}
          />

          {/* Czas rejestruje sie na projekt (rentownosc) — zadanie sprzedazowe go nie ma. */}
          {task.project && (
            <>
              <TimeLogger taskId={task.id} projectId={task.project.id} />

              <Card>
                <CardHeader
                  title="Wpisy czasu"
                  subtitle={`${task.timeLogs.length} ${task.timeLogs.length === 1 ? "wpis" : "wpisów"}`}
                />
                <div className="p-3">
                  {task.timeLogs.length === 0 ? (
                    <p className="px-2.5 py-3 text-[13px] text-muted">
                      Brak zarejestrowanych godzin na tym zadaniu.
                    </p>
                  ) : (
                    <ul className="space-y-1">
                      {task.timeLogs.map((log) => (
                        <li
                          key={log.id}
                          className="flex items-center gap-3 rounded-xl px-2.5 py-1.5 text-[12.5px]"
                        >
                          <span className="font-mono text-[11px] text-muted">
                            {formatDate(log.workDate)}
                          </span>
                          <span className="min-w-0 flex-1 truncate text-ink-soft">
                            {log.user.fullName}
                            {log.note ? ` — ${log.note}` : ""}
                          </span>
                          <span className="shrink-0 font-mono text-ink">{formatHours(log.hours)}</span>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </Card>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
