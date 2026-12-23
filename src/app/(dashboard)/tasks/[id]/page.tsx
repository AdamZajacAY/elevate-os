import Link from "next/link";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { requireModule } from "@/server/session";
import { canRead, taskScopeWhere } from "@/lib/rbac";
import { canViewClient, taskPermissions } from "@/server/access";
import { Card, CardHeader, StatTile } from "@/components/ui/Card";
import { Pill, priorityTone } from "@/components/ui/Pill";
import { CommentThread } from "@/components/discussion/CommentThread";
import { NotesPanel } from "@/components/discussion/NotesPanel";
import { NOTE_ORDER, NOTE_SELECT, mentionCandidates } from "@/server/services/discussion";
import { taskHistory } from "@/server/services/taskHistory";
import { TimeLogger } from "@/components/tasks/TimeLogger";
import { EditTaskButton } from "@/components/tasks/EditTaskButton";
import { TaskCollaborators } from "@/components/tasks/TaskCollaborators";
import { OverdueBadge } from "@/components/tasks/Overdue";
import { TaskKindIcon } from "@/components/tasks/TaskKind";
import { TASK_STATUS_LABEL, PRIORITY_LABEL, PHASE_LABEL, labelOf } from "@/lib/domain";
import { formatDate, formatDateTime, formatHours, formatTime, daysUntil, dayKey } from "@/lib/format";
import { formatWhen, isOverdue, isScheduledKind, taskKindLabel } from "@/lib/tasks";
import { describeRecurrence, ruleFromRow } from "@/lib/recurrence";
import { changesWord, notesWord } from "@/lib/discussion";

/** Link do spotkania online pokazujemy jako link; adres albo numer — jako tekst. */
function isUrl(value: string): boolean {
  return /^https?:\/\/\S+$/i.test(value.trim());
}

/** Numer telefonu do linku tel: — bez spacji i myslnikow. */
function telHref(phone: string): string {
  return `tel:${phone.replace(/[^\d+]/g, "")}`;
}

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
      client: { select: { id: true, name: true, ownerId: true } },
      opportunity: { select: { id: true, title: true, ownerId: true } },
      contact: {
        select: { id: true, fullName: true, position: true, phone: true, email: true },
      },
      createdBy: { select: { fullName: true } },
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
      notes: { select: NOTE_SELECT, orderBy: NOTE_ORDER },
      timeLogs: {
        include: { user: { select: { fullName: true } } },
        orderBy: { workDate: "desc" },
      },
    },
  });
  if (!task) notFound();

  const perm = taskPermissions(user.id, user.role, task);
  const crm = task.projectId === null;
  // Karta klienta tylko w zakresie — konsultant otwiera swoich klientow.
  const canOpenClient =
    canRead(user.role, "crm") && !!task.clientId && (await canViewClient(user.id, user.role, task.clientId));

  const [teamMembers, mentionable, history] = await Promise.all([
    prisma.user.findMany({
      where: { isActive: true },
      select: { id: true, fullName: true },
      orderBy: { fullName: "asc" },
    }),
    // Wspomniec mozna tylko kogos, kto zadanie widzi — inaczej powiadomienie prowadzi w 404.
    mentionCandidates({ kind: "task", id: task.id, code: task.code, title: task.title }),
    taskHistory(task.id),
  ]);
  const statusLabel = labelOf(TASK_STATUS_LABEL, task.status);

  const days = daysUntil(task.dueDate);
  const overdue = isOverdue(task.dueDate, task.status);
  const scheduled = isScheduledKind(task.kind);
  const kindLabel = taskKindLabel(task.kind);
  const seriesLabel = task.series
    ? describeRecurrence(ruleFromRow(task.series), task.series.anchorDate.toISOString().slice(0, 10))
    : null;
  // Seria jest "w toku", dopoki generuje kolejne wystapienia albo ma juz zaplanowane
  // pozniejsze — seria "6 razy" powstaje od razu cala, a nadal da sie ja zmieniac dalej.
  const seriesOpen =
    !!task.series &&
    (!task.series.endedAt ||
      (task.dueDate !== null &&
        (await prisma.task.count({
          where: {
            seriesId: task.seriesId,
            id: { not: task.id },
            dueDate: { gt: task.dueDate },
            status: { not: "DONE" },
          },
        })) > 0));

  // Kontakty klienta do zmiany "z kim" — tylko dla osob z dostepem do CRM. Konsultant
  // prowadzacy call widzi swoj kontakt (ponizej), ale nie cala liste osob klienta.
  const editContacts =
    crm && canOpenClient && perm.canWrite && task.clientId
      ? await prisma.clientContact.findMany({
          where: { clientId: task.clientId, anonymizedAt: null },
          select: { id: true, fullName: true, position: true, phone: true, email: true },
          orderBy: [{ isPrimary: "desc" }, { fullName: "asc" }],
        })
      : undefined;

  // Kafelek terminu: dzien jako wartosc, godziny i "od" w podpowiedzi.
  const whenStart = task.startAt ?? task.dueDate;
  const whenValue = scheduled ? formatDate(whenStart) : formatDate(task.dueDate);
  const sameDay = !!task.startAt && !!task.dueDate && dayKey(task.startAt) === dayKey(task.dueDate);
  const whenHint = [
    scheduled && task.hasTime && task.startAt && task.dueDate
      ? sameDay
        ? `${formatTime(task.startAt)}–${formatTime(task.dueDate)}`
        : `do ${formatWhen(null, task.dueDate, true)}`
      : null,
    scheduled && !task.hasTime && task.startAt && task.dueDate && !sameDay
      ? `do ${formatDate(task.dueDate)}`
      : null,
    !scheduled && task.hasTime && task.dueDate ? `godz. ${formatTime(task.dueDate)}` : null,
    !scheduled && task.startAt
      ? `od ${task.hasTime ? formatWhen(null, task.startAt, true) : formatDate(task.startAt)}`
      : null,
    days === null || task.status === "DONE"
      ? null
      : days < 0
        ? `${-days} dni po terminie`
        : days === 0
          ? "dziś"
          : `za ${days} dni`,
  ]
    .filter(Boolean)
    .join(" · ");

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2.5">
            <span className="font-mono text-[11.5px] text-accent">{task.code}</span>
            {scheduled && (
              <Pill tone="accent">
                <TaskKindIcon kind={task.kind} className="h-3 w-3" />
                {kindLabel}
              </Pill>
            )}
            {seriesLabel && (
              <span title={seriesOpen ? "Powtarza się" : "Seria zakończona"}>
                <Pill tone={seriesOpen ? "accent" : "neutral"}>↻ {seriesLabel}</Pill>
              </span>
            )}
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
                kind: task.kind,
                startAt: task.startAt?.toISOString() ?? null,
                dueDate: task.dueDate?.toISOString() ?? null,
                hasTime: task.hasTime,
                location: task.location,
                contactId: task.contactId,
                series: seriesLabel ? { label: seriesLabel, open: seriesOpen } : null,
              }}
              contacts={editContacts}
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
          {scheduled ? (
            <>
              <strong className="font-semibold">
                {task.kind === "CALL" ? "Call" : "Spotkanie"} po terminie
              </strong>{" "}
              — {task.kind === "CALL" ? "miał się odbyć" : "miało się odbyć"} {formatDate(task.dueDate)}.
              Jeśli się odbyło, oznacz jako zrobione; jeśli nie — przełóż na nowy termin.
            </>
          ) : (
            <>
              <strong className="font-semibold">Zadanie po terminie</strong> — termin minął{" "}
              {formatDate(task.dueDate)}. Zamknij je albo uzgodnij nowy termin.
            </>
          )}
        </p>
      )}

      <div className="grid grid-cols-2 gap-3.5 lg:grid-cols-4">
        <StatTile
          label={scheduled ? "Prowadzi" : "Wykonawca"}
          value={
            // Dlugie nazwisko na telefonie wychodzilo poza kafelek — mniejsza czcionka i lamanie.
            <span className="block break-words text-xl sm:text-2xl">
              {task.assignee?.fullName ?? task.expert?.fullName ?? "nieprzypisane"}
            </span>
          }
          hint={task.expert ? `ekspert · ${task.expert.specialty}` : undefined}
        />
        <StatTile
          label={scheduled ? "Kiedy" : task.startAt ? "Od – do" : "Termin"}
          value={whenValue}
          hint={whenHint || undefined}
          tone={
            overdue
              ? "crit"
              : task.status !== "DONE" && days !== null && days <= 3
                ? scheduled
                  ? "accent"
                  : "warn"
                : "ink"
          }
        />
        {crm ? (
          <StatTile
            label={scheduled ? "Uczestnicy z zespołu" : "Współpracownicy"}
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
        <StatTile
          label="Komentarze"
          value={String(task.comments.length)}
          hint={task.notes.length > 0 ? `+ ${task.notes.length} ${notesWord(task.notes.length)}` : undefined}
        />
      </div>

      {(scheduled || task.location || task.contact) && (
        <Card>
          <CardHeader
            title={scheduled ? `Szczegóły: ${kindLabel.toLowerCase()}` : "Szczegóły"}
            subtitle={formatWhen(task.startAt, task.dueDate, task.hasTime)}
          />
          <dl className="grid gap-x-6 gap-y-3 px-5 py-4 text-[13.5px] sm:grid-cols-2">
            <div className="min-w-0">
              <dt className="font-mono text-[10.5px] uppercase tracking-wider text-muted">Z kim</dt>
              <dd className="mt-1 text-ink">
                {task.contact ? (
                  <>
                    <span className="font-semibold">{task.contact.fullName}</span>
                    {task.contact.position && (
                      <span className="text-ink-soft"> · {task.contact.position}</span>
                    )}
                    {(task.contact.phone || task.contact.email) && (
                      <span className="mt-0.5 flex flex-wrap gap-x-3 text-[13px]">
                        {task.contact.phone && (
                          <a href={telHref(task.contact.phone)} className="text-accent hover:underline">
                            {task.contact.phone}
                          </a>
                        )}
                        {task.contact.email && (
                          <a
                            href={`mailto:${task.contact.email}`}
                            className="min-w-0 truncate text-accent hover:underline"
                          >
                            {task.contact.email}
                          </a>
                        )}
                      </span>
                    )}
                  </>
                ) : (
                  <span className="text-muted">nie wskazano osoby</span>
                )}
              </dd>
            </div>
            <div className="min-w-0">
              <dt className="font-mono text-[10.5px] uppercase tracking-wider text-muted">
                {task.kind === "CALL" ? "Numer albo link" : "Miejsce albo link"}
              </dt>
              <dd className="mt-1 break-words text-ink">
                {task.location ? (
                  isUrl(task.location) ? (
                    <a
                      href={task.location.trim()}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-accent hover:underline"
                    >
                      {task.location}
                    </a>
                  ) : (
                    task.location
                  )
                ) : (
                  <span className="text-muted">nie podano</span>
                )}
              </dd>
            </div>
          </dl>
        </Card>
      )}

      {task.description && (
        <Card>
          <CardHeader title="Opis" />
          <p className="whitespace-pre-wrap px-5 py-4 text-[13.5px] text-ink-soft">
            {task.description}
          </p>
        </Card>
      )}

      <div className="grid gap-5 lg:grid-cols-[1.4fr_1fr]">
        <div className="space-y-5">
          <NotesPanel
            target={{ taskId: task.id }}
            currentUserId={user.id}
            isAdmin={user.role === "ADMIN"}
            notes={task.notes.map((n) => ({
              ...n,
              createdAt: n.createdAt.toISOString(),
              editedAt: n.editedAt?.toISOString() ?? null,
            }))}
          />

          <CommentThread
            target={{ taskId: task.id }}
            currentUserId={user.id}
            isAdmin={user.role === "ADMIN"}
            mentionable={mentionable}
            comments={task.comments.map((c) => ({
              id: c.id,
              body: c.body,
              authorId: c.author.id,
              authorName: c.author.fullName,
              createdAt: c.createdAt.toISOString(),
            }))}
          />

          {/* Historia z dziennika audytu — zwinieta, zeby nie przykrywala dyskusji. */}
          <Card>
            <details className="group">
              <summary className="flex cursor-pointer list-none items-center justify-between gap-4 px-5 py-4">
                <span>
                  <span className="block font-display text-[15.5px] font-bold text-ink">Historia zmian</span>
                  <span className="block text-[12.5px] text-muted">
                    {history.length === 0
                      ? "brak zapisanych zmian"
                      : `${history.length} ${changesWord(history.length)}${history.length === 50 ? " (ostatnie)" : ""}`}
                  </span>
                </span>
                <span className="font-mono text-[11px] text-muted group-open:hidden">pokaż</span>
                <span className="hidden font-mono text-[11px] text-muted group-open:inline">zwiń</span>
              </summary>
              {history.length > 0 && (
                <ol className="space-y-2 border-t border-border px-5 py-4" aria-label="Historia zmian zadania">
                  {history.map((h) => (
                    <li key={h.id} className="text-[12.5px] leading-relaxed">
                      <span className="font-mono text-[11px] text-muted">{formatDateTime(h.at)}</span>{" "}
                      <span className="font-semibold text-ink">{h.who}</span>{" "}
                      <span className="text-ink-soft">{h.text}</span>
                    </li>
                  ))}
                </ol>
              )}
            </details>
          </Card>
        </div>

        <div className="space-y-5">
          <TaskCollaborators
            taskId={task.id}
            assigneeId={task.assigneeId}
            collaborators={task.collaborators.map((c) => c.user)}
            users={teamMembers}
            currentUserId={user.id}
            canManage={perm.canManageCollaborators}
            meeting={scheduled}
            recurring={seriesOpen}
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
