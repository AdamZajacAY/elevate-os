"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Card } from "@/components/ui/Card";
import { Pill, priorityTone } from "@/components/ui/Pill";
import { EmptyState } from "@/components/ui/EmptyState";
import {
  KANBAN_COLUMNS,
  TASK_STATUS_LABEL,
  PRIORITY_LABEL,
  type TaskStatus,
  labelOf,
} from "@/lib/domain";
import { formatHours } from "@/lib/format";
import { CRM_FILTER, isOverdue, laterOccurrences } from "@/lib/tasks";
import { OverdueBadge, OVERDUE_CARD } from "@/components/tasks/Overdue";
import { RecurringTag, TaskKindTag } from "@/components/tasks/TaskKind";
import { WhenLines } from "@/components/tasks/When";
import { NewTaskDialog } from "@/components/NewTaskDialog";

export type TaskRow = {
  id: string;
  code: string;
  /** TASK | MEETING | CALL */
  kind: string;
  title: string;
  status: string;
  priority: string;
  startAt: string | null;
  dueDate: string | null;
  hasTime: boolean;
  location: string | null;
  estimatedHours: number | null;
  actualHours: number;
  assigneeId: string | null;
  assigneeName: string | null;
  /** Zadanie projektowe — projekt; sprzedazowe (CRM) — null i wypelniony klient. */
  projectId: string | null;
  projectCode: string | null;
  projectName: string | null;
  clientId: string | null;
  clientName: string | null;
  opportunityTitle: string | null;
  collaboratorIds: string[];
  collaboratorNames: string[];
  /** Wystapienie serii — id serii i opis reguly ("co tydzień w pn"). */
  seriesId: string | null;
  seriesLabel: string | null;
};


type View = "kanban" | "lista" | "moje";

const VIEW_LABEL: Record<View, string> = {
  kanban: "Kanban",
  lista: "Lista",
  moje: "Moje zadania",
};

/** "1 pozycja", "3 pozycje", "5 pozycji", "22 pozycje". */
function itemsWord(n: number): string {
  if (n === 1) return "pozycja";
  const last = n % 10;
  const lastTwo = n % 100;
  return last >= 2 && last <= 4 && (lastTwo < 12 || lastTwo > 14) ? "pozycje" : "pozycji";
}

/** Filtr rodzaju — wartosci jak w bazie, w adresie jako `rodzaj`. */
const KIND_FILTER: { value: string; label: string }[] = [
  { value: "", label: "Wszystkie rodzaje" },
  { value: "TASK", label: "Zadania" },
  { value: "MEETING", label: "Spotkania" },
  { value: "CALL", label: "Calle" },
];

export function TasksView({
  tasks,
  projects,
  assignees,
  currentUserId,
  canOpenClients,
  initialView,
  initialProjectId,
  initialKind,
}: {
  tasks: TaskRow[];
  projects: { id: string; code: string; name: string }[];
  assignees: { id: string; fullName: string }[];
  currentUserId: string;
  /** Karta klienta jest w module CRM — konsultant widzi nazwe klienta bez linku. */
  canOpenClients: boolean;
  initialView: View;
  initialProjectId: string;
  initialKind: string;
}) {
  const router = useRouter();
  const [view, setView] = useState<View>(initialView);
  const [projectId, setProjectId] = useState(initialProjectId);
  const [kind, setKind] = useState(initialKind);
  const [rows, setRows] = useState(tasks);

  // `router.refresh()` przerysowuje komponent serwerowy, ale React zachowuje stan
  // kliencki — bez tej synchronizacji nowo utworzone zadanie bylo niewidoczne
  // az do pelnego przeladowania strony.
  useEffect(() => setRows(tasks), [tasks]);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [allOccurrences, setAllOccurrences] = useState(false);

  const { visible, hiddenOccurrences } = useMemo(() => {
    let out = rows;
    if (projectId === CRM_FILTER) out = out.filter((t) => t.projectId === null);
    else if (projectId) out = out.filter((t) => t.projectId === projectId);
    if (kind) out = out.filter((t) => t.kind === kind);
    // "Moje" = odpowiadam za zadanie albo przy nim wspolpracuje.
    if (view === "moje") {
      out = out.filter(
        (t) => t.assigneeId === currentUserId || t.collaboratorIds.includes(currentUserId),
      );
    }
    if (allOccurrences) return { visible: out, hiddenOccurrences: 0 };
    const { hidden } = laterOccurrences(out);
    return { visible: out.filter((t) => !hidden.has(t.id)), hiddenOccurrences: hidden.size };
  }, [rows, projectId, kind, view, currentUserId, allOccurrences]);
  const overdueCount = visible.filter((t) => isOverdue(t.dueDate, t.status)).length;

  /**
   * Widok i kontekst w adresie — link da sie odeslac, a zmiana kontekstu
   * przeladowuje liste z serwera (serwer filtruje po `projekt`, wiec bez tego
   * powrot do "wszystkich" pokazywal tylko zadania poprzednio wybranego projektu).
   */
  function syncUrl(nextView: View, nextProjectId: string, nextKind: string = kind) {
    const params = new URLSearchParams();
    if (nextView !== "kanban") params.set("widok", nextView);
    if (nextProjectId) params.set("projekt", nextProjectId);
    if (nextKind) params.set("rodzaj", nextKind);
    const query = params.toString();
    router.replace(query ? `/tasks?${query}` : "/tasks", { scroll: false });
  }

  /** Zmiana statusu wprost na tablicy — optymistycznie, z cofnieciem przy odmowie. */
  async function moveTask(taskId: string, status: TaskStatus) {
    const before = rows;
    setRows((prev) => prev.map((t) => (t.id === taskId ? { ...t, status } : t)));
    setError(null);

    const res = await fetch(`/api/tasks/${taskId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status }),
    });
    if (!res.ok) {
      setRows(before);
      const body = await res.json().catch(() => ({}));
      setError(body.error ?? "Nie udało się zmienić statusu zadania.");
      return;
    }
    router.refresh();
  }

  const selectClass =
    "rounded-lg border border-border bg-surface px-3 py-1.5 text-[13px] text-ink outline-none focus:border-accent";

  return (
    <div className="space-y-5">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="section-label">
            Projekty i sprzedaż
          </p>
          <h1 className="mt-1 font-display text-[28px] font-black tracking-tight text-ink">
            Zadania
          </h1>
          <p className="mt-1 text-[13.5px] text-ink-soft">
            {visible.length} {itemsWord(visible.length)} w tym widoku
            {overdueCount > 0 && (
              <span className="font-semibold text-crit"> · {overdueCount} po terminie</span>
            )}
          </p>
        </div>
        <button
          onClick={() => setDialogOpen(true)}
          disabled={projects.length === 0}
          className="rounded-lg bg-accent-deep px-4 py-2 text-[13.5px] font-bold text-on-accent hover:opacity-90 disabled:opacity-40"
        >
          Nowe zadanie
        </button>
      </header>

      <div className="flex flex-wrap items-center gap-2.5">
        <div className="flex rounded-lg border border-border bg-surface p-0.5">
          {(Object.keys(VIEW_LABEL) as View[]).map((v) => (
            <button
              key={v}
              onClick={() => {
                setView(v);
                syncUrl(v, projectId);
              }}
              className={`px-3 py-1.5 text-[13px] font-semibold transition-colors ${
                view === v ? "bg-accent-soft text-accent" : "text-muted hover:text-ink"
              }`}
            >
              {VIEW_LABEL[v]}
            </button>
          ))}
        </div>

        <select
          value={projectId}
          onChange={(e) => {
            setProjectId(e.target.value);
            syncUrl(view, e.target.value);
          }}
          aria-label="Kontekst zadań"
          className={selectClass}
        >
          <option value="">Wszystkie zadania</option>
          <option value={CRM_FILTER}>Sprzedaż (CRM)</option>
          {projects.length > 0 && (
            <optgroup label="Projekty">
              {projects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.code} · {p.name}
                </option>
              ))}
            </optgroup>
          )}
        </select>

        <select
          value={kind}
          onChange={(e) => {
            setKind(e.target.value);
            syncUrl(view, projectId, e.target.value);
          }}
          aria-label="Rodzaj"
          className={selectClass}
        >
          {KIND_FILTER.map((k) => (
            <option key={k.value} value={k.value}>
              {k.label}
            </option>
          ))}
        </select>

        {(hiddenOccurrences > 0 || allOccurrences) && (
          <button
            type="button"
            onClick={() => setAllOccurrences((v) => !v)}
            className="px-1.5 py-1.5 text-[12.5px] font-semibold text-accent hover:underline"
          >
            {allOccurrences
              ? "↻ Pokaż tylko najbliższe wystąpienia serii"
              : `↻ Pokaż dalsze wystąpienia serii (${hiddenOccurrences})`}
          </button>
        )}
      </div>

      {error && (
        <p className="rounded-lg border border-crit bg-crit-soft px-3 py-2 text-[13px] text-crit">
          {error}
        </p>
      )}

      {visible.length === 0 ? (
        <EmptyState
          title="Brak zadań w tym widoku"
          hint={view === "moje" ? "Nic nie jest przypisane do Ciebie." : "Zmień filtr kontekstu."}
        />
      ) : view === "kanban" ? (
        <KanbanBoard
          tasks={visible}
          onMove={moveTask}
          currentUserId={currentUserId}
          canOpenClients={canOpenClients}
        />
      ) : (
        <TaskList tasks={visible} currentUserId={currentUserId} canOpenClients={canOpenClients} />
      )}

      {dialogOpen && (
        <NewTaskDialog
          projects={projects}
          assignees={assignees}
          defaultProjectId={
            projectId && projectId !== CRM_FILTER ? projectId : projects[0]?.id || ""
          }
          onClose={() => setDialogOpen(false)}
          onCreated={() => {
            setDialogOpen(false);
            router.refresh();
          }}
        />
      )}
    </div>
  );
}

/**
 * Kontekst zadania: kod projektu albo klient z CRM (z szansa, jesli dotyczy).
 * Konsultant nie ma modulu CRM — dostaje sama nazwe klienta, bez linku do 404.
 */
function ContextLabel({ task, canOpenClients }: { task: TaskRow; canOpenClients: boolean }) {
  if (task.projectId) {
    return (
      <Link
        href={`/projects/${task.projectId}`}
        title={task.projectName ?? undefined}
        className="font-mono text-[10.5px] text-accent hover:underline"
      >
        {task.projectCode}
      </Link>
    );
  }
  const label = (
    <>
      <span className="mr-1 rounded bg-accent-soft px-1 py-px font-mono text-[9.5px] font-bold text-accent">
        CRM
      </span>
      {task.clientName}
    </>
  );
  return (
    <span
      className="block min-w-0 truncate text-[11px] text-ink-soft"
      title={[task.clientName, task.opportunityTitle].filter(Boolean).join(" · ")}
    >
      {canOpenClients && task.clientId ? (
        <Link href={`/crm/clients/${task.clientId}`} className="hover:text-accent">
          {label}
        </Link>
      ) : (
        label
      )}
      {task.opportunityTitle && <span className="text-muted"> · {task.opportunityTitle}</span>}
    </span>
  );
}

/** Wykonawca i liczba wspolpracownikow; "wspolpraca", gdy to nie Ty odpowiadasz. */
function PeopleLabel({ task, currentUserId }: { task: TaskRow; currentUserId: string }) {
  const helping = task.assigneeId !== currentUserId && task.collaboratorIds.includes(currentUserId);
  return (
    <span
      className="flex min-w-0 items-baseline gap-1 text-muted"
      title={
        task.collaboratorNames.length > 0
          ? `Współpracują: ${task.collaboratorNames.join(", ")}`
          : undefined
      }
    >
      {/* Obcina sie samo nazwisko — "+N" i "wspolpraca" zostaja widoczne. */}
      <span className="min-w-0 truncate">{task.assigneeName ?? "nieprzypisane"}</span>
      {task.collaboratorNames.length > 0 && (
        <span className="shrink-0">+{task.collaboratorNames.length}</span>
      )}
      {helping && <span className="shrink-0 font-semibold text-accent">· współpraca</span>}
    </span>
  );
}

function KanbanBoard({
  tasks,
  onMove,
  currentUserId,
  canOpenClients,
}: {
  tasks: TaskRow[];
  onMove: (id: string, status: TaskStatus) => void;
  currentUserId: string;
  canOpenClients: boolean;
}) {
  return (
    // Sciezki z minimum, nie `grid-cols-5` (minmax(0,1fr)): przy 1280 px piec kolumn
    // po 220 px sie nie miescilo i karty nachodzily na sasiednie kolumny.
    <div className="grid gap-3 overflow-x-auto md:grid-cols-[repeat(3,minmax(200px,1fr))] xl:grid-cols-[repeat(5,minmax(176px,1fr))]">
      {KANBAN_COLUMNS.map((column) => {
        const columnTasks = tasks.filter((t) => t.status === column);
        return (
          <div key={column} className="min-w-0">
            <div className="mb-2 flex items-center justify-between px-1">
              <span className="font-mono text-[10.5px] uppercase tracking-wider text-muted">
                {TASK_STATUS_LABEL[column]}
              </span>
              <span className="font-mono text-[10.5px] text-muted">{columnTasks.length}</span>
            </div>
            <div className="space-y-2">
              {columnTasks.map((task) => (
                <TaskCard
                  key={task.id}
                  task={task}
                  onMove={onMove}
                  currentUserId={currentUserId}
                  canOpenClients={canOpenClients}
                />
              ))}
              {columnTasks.length === 0 && (
                <div className="rounded-xl border border-dashed border-border px-3 py-5 text-center text-[12px] text-muted">
                  pusto
                </div>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}

function TaskCard({
  task,
  onMove,
  currentUserId,
  canOpenClients,
}: {
  task: TaskRow;
  onMove: (id: string, status: TaskStatus) => void;
  currentUserId: string;
  canOpenClients: boolean;
}) {
  const overdue = isOverdue(task.dueDate, task.status);

  return (
    <div
      className={`rounded-xl border border-border bg-surface p-3 shadow-card ${overdue ? OVERDUE_CARD : ""}`}
    >
      <div className="flex items-center justify-between gap-2">
        <div className="min-w-0">
          <ContextLabel task={task} canOpenClients={canOpenClients} />
        </div>
        <Pill tone={priorityTone(task.priority)}>{labelOf(PRIORITY_LABEL, task.priority)}</Pill>
      </div>
      <Link
        href={`/tasks/${task.id}`}
        className="mt-1.5 block text-[13px] font-medium leading-snug text-ink hover:text-accent"
      >
        {task.title}
      </Link>
      {(task.kind !== "TASK" || overdue || task.seriesLabel) && (
        <div className="mt-1.5 flex flex-wrap gap-1.5">
          <TaskKindTag kind={task.kind} />
          <RecurringTag label={task.seriesLabel} />
          {overdue && <OverdueBadge dueDate={task.dueDate} />}
        </div>
      )}
      <div className="mt-2 flex items-end justify-between gap-2 text-[11px]">
        <PeopleLabel task={task} currentUserId={currentUserId} />
        <span
          className={`shrink-0 text-right font-mono ${overdue ? "font-semibold text-crit" : "text-muted"}`}
        >
          <WhenLines startAt={task.startAt} dueDate={task.dueDate} hasTime={task.hasTime} empty="—" />
        </span>
      </div>
      <select
        value={task.status}
        onChange={(e) => onMove(task.id, e.target.value as TaskStatus)}
        aria-label={`Zmień status zadania ${task.code}`}
        className="mt-2.5 w-full rounded-lg border border-border bg-bg px-2 py-1 text-[11.5px] text-ink-soft outline-none focus:border-accent"
      >
        {KANBAN_COLUMNS.map((s) => (
          <option key={s} value={s}>
            {TASK_STATUS_LABEL[s]}
          </option>
        ))}
      </select>
    </div>
  );
}

function TaskList({
  tasks,
  currentUserId,
  canOpenClients,
}: {
  tasks: TaskRow[];
  currentUserId: string;
  canOpenClients: boolean;
}) {
  // Kolumna godzin tylko tam, gdzie sa zadania projektowe — sprzedazowe czasu nie maja.
  const showHours = tasks.some((t) => t.projectId !== null);
  return (
    <Card className="overflow-x-auto">
      <table className={`w-full text-[13px] ${showHours ? "min-w-[960px]" : "min-w-[880px]"}`}>
        <thead>
          <tr className="border-b border-border bg-surface-2 text-left font-mono text-[10.5px] uppercase tracking-wider text-muted">
            <th className="px-4 py-3">Kod</th>
            <th className="px-4 py-3">Zadanie</th>
            <th className="px-4 py-3">Kontekst</th>
            <th className="px-4 py-3">Wykonawca</th>
            <th className="px-4 py-3">Priorytet</th>
            <th className="px-4 py-3">Status</th>
            {showHours && <th className="px-4 py-3">Godziny</th>}
            <th className="px-4 py-3">Kiedy</th>
          </tr>
        </thead>
        <tbody>
          {tasks.map((task) => {
            const overdue = isOverdue(task.dueDate, task.status);
            return (
              <tr
                key={task.id}
                className={`border-b border-border last:border-0 hover:bg-surface-2 ${overdue ? "task-overdue" : ""}`}
              >
                <td
                  className={`whitespace-nowrap px-4 py-2.5 font-mono text-[11px] text-muted ${overdue ? "task-overdue-bar" : ""}`}
                >
                  <Link href={`/tasks/${task.id}`} className="hover:text-accent">
                    {task.code}
                  </Link>
                </td>
                <td className="min-w-[200px] px-4 py-2.5">
                  <Link href={`/tasks/${task.id}`} className="text-ink hover:text-accent">
                    {task.title}
                  </Link>
                  {/* Etykiety przy tytule, nie w kolumnie terminu — ta bywa poza ekranem
                      przy przewijanej tabeli, a stan ma byc widoczny od razu. */}
                  {(task.kind !== "TASK" || overdue || task.seriesLabel) && (
                    <span className="mt-1 flex flex-wrap gap-1.5">
                      <TaskKindTag kind={task.kind} />
                      <RecurringTag label={task.seriesLabel} />
                      {overdue && <OverdueBadge dueDate={task.dueDate} />}
                    </span>
                  )}
                </td>
                <td className="max-w-[180px] px-4 py-2.5">
                  <ContextLabel task={task} canOpenClients={canOpenClients} />
                </td>
                {/* Szerokosc ograniczona — nazwisko z "+1" bez zawijania rozpychalo tabele
                    i kolumna "Kiedy" wypadala poza ekran przy 1280 px. */}
                <td className="max-w-[160px] px-4 py-2.5 text-ink-soft">
                  <PeopleLabel task={task} currentUserId={currentUserId} />
                </td>
                <td className="px-4 py-2.5">
                  <Pill tone={priorityTone(task.priority)}>
                    {labelOf(PRIORITY_LABEL, task.priority)}
                  </Pill>
                </td>
                <td className="px-4 py-2.5 text-ink-soft">
                  {labelOf(TASK_STATUS_LABEL, task.status)}
                </td>
                {showHours && (
                  <td className="whitespace-nowrap px-4 py-2.5 font-mono text-[11.5px] text-ink-soft">
                    {/* Zadanie sprzedazowe nie ma godzin — czas liczy sie do projektow */}
                    {task.projectId === null
                      ? "—"
                      : `${formatHours(task.actualHours)}${task.estimatedHours ? ` / ${formatHours(task.estimatedHours)}` : ""}`}
                  </td>
                )}
                <td
                  className={`whitespace-nowrap px-4 py-2.5 font-mono text-[11.5px] ${
                    overdue ? "font-semibold text-crit" : "text-muted"
                  }`}
                >
                  <WhenLines startAt={task.startAt} dueDate={task.dueDate} hasTime={task.hasTime} empty="—" />
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </Card>
  );
}
