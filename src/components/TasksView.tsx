"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Card } from "@/components/ui/Card";
import { MoveArrow } from "@/components/ui/MoveArrow";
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
import { ImportTasksDialog } from "@/components/tasks/ImportTasksDialog";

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
  projects: { id: string; code: string; name: string; stages: { id: string; name: string }[] }[];
  assignees: { id: string; fullName: string }[];
  currentUserId: string;
  /** Karta klienta jest w module CRM — konsultant widzi nazwe klienta bez linku. */
  canOpenClients: ClientLinkRule;
  initialView: View;
  initialProjectId: string;
  initialKind: string;
}) {
  const router = useRouter();
  const [view, setView] = useState<View>(initialView);
  const [projectId, setProjectId] = useState(initialProjectId);
  const [kind, setKind] = useState(initialKind);
  const [rows, setRows] = useState(tasks);

  // Kolejka zmian per zadanie: szybkie klikniecia strzalek ida do serwera po kolei —
  // rownolegle odpowiedzi moglyby przyjsc w innej kolejnosci i karta wyladowalaby nie tam.
  const pending = useRef(new Map<string, Promise<void>>());
  // Statusy zmienione na tablicy, ktorych serwer jeszcze nie potwierdzil. Odswiezenie
  // po pierwszym ruchu potrafi przyjsc juz po drugim i cofaloby karte o kolumne.
  const optimistic = useRef(new Map<string, string>());
  // Status sprzed zamkniecia — odznaczenie checkboxa wraca tam, a nie zawsze do "Do zrobienia".
  const statusBeforeDone = useRef(new Map<string, TaskStatus>());

  // `router.refresh()` przerysowuje komponent serwerowy, ale React zachowuje stan
  // kliencki — bez tej synchronizacji nowo utworzone zadanie bylo niewidoczne
  // az do pelnego przeladowania strony. Niepotwierdzone zmiany statusu zostaja na wierzchu.
  useEffect(() => {
    setRows(
      tasks.map((t) => {
        const want = optimistic.current.get(t.id);
        if (want === undefined) return t;
        if (t.status === want && !pending.current.has(t.id)) {
          optimistic.current.delete(t.id);
          return t;
        }
        return { ...t, status: want };
      }),
    );
  }, [tasks]);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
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

  /**
   * Zmiana statusu wprost na tablicy (strzalki, przeciagniecie, lista statusow, checkbox) —
   * optymistycznie, z cofnieciem przy odmowie.
   */
  function moveTask(taskId: string, status: TaskStatus) {
    const current = rows.find((t) => t.id === taskId);
    if (!current || current.status === status) return;
    const from = current.status;
    if (status === "DONE") statusBeforeDone.current.set(taskId, from as TaskStatus);
    optimistic.current.set(taskId, status);
    setRows((prev) => prev.map((t) => (t.id === taskId ? { ...t, status } : t)));
    setError(null);

    // Cofamy tylko to zadanie — inne karty mogly sie w tym czasie ruszyc.
    const revert = (message: string) => {
      optimistic.current.delete(taskId);
      setRows((prev) => prev.map((t) => (t.id === taskId ? { ...t, status: from } : t)));
      setError(message);
    };
    const send = async () => {
      try {
        const res = await fetch(`/api/tasks/${taskId}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ status }),
        });
        if (res.ok) return;
        const body = await res.json().catch(() => ({}));
        revert(body.error ?? "Nie udało się zmienić statusu zadania.");
      } catch {
        revert("Brak połączenia z serwerem — status nie został zmieniony.");
      }
    };

    const job = (pending.current.get(taskId) ?? Promise.resolve()).then(send);
    pending.current.set(taskId, job);
    void job.then(() => {
      // Odswiezenie dopiero po ostatniej zmianie tego zadania — wczesniejsze nadpisaloby
      // karte stanem serwera sprzed kolejnego klikniecia.
      if (pending.current.get(taskId) !== job) return;
      pending.current.delete(taskId);
      router.refresh();
    });
  }

  /** Checkbox na karcie i w liscie: zamyka zadanie albo otwiera je z powrotem. */
  function toggleDone(task: TaskRow) {
    if (task.status !== "DONE") return moveTask(task.id, "DONE");
    const back = statusBeforeDone.current.get(task.id) ?? "TODO";
    statusBeforeDone.current.delete(task.id);
    moveTask(task.id, back);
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
        <div className="flex gap-2">
          <button
            onClick={() => setImportOpen(true)}
            disabled={projects.length === 0}
            className="rounded-lg border border-border px-4 py-2 text-[13.5px] font-semibold text-ink-soft hover:bg-surface-2 disabled:opacity-40"
          >
            Importuj
          </button>
          <button
            onClick={() => setDialogOpen(true)}
            disabled={projects.length === 0}
            className="rounded-lg bg-accent-deep px-4 py-2 text-[13.5px] font-bold text-on-accent hover:opacity-90 disabled:opacity-40"
          >
            Nowe zadanie
          </button>
        </div>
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
          onToggleDone={toggleDone}
          currentUserId={currentUserId}
          canOpenClients={canOpenClients}
        />
      ) : (
        <TaskList
          tasks={visible}
          onToggleDone={toggleDone}
          currentUserId={currentUserId}
          canOpenClients={canOpenClients}
        />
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

      {importOpen && (
        <ImportTasksDialog
          projects={projects}
          defaultProjectId={projectId && projectId !== CRM_FILTER ? projectId : ""}
          onClose={() => setImportOpen(false)}
          onImported={() => router.refresh()}
        />
      )}
    </div>
  );
}

/**
 * Ktore karty klientow wolno linkowac: `true` — wszystkie (pelny CRM), lista id —
 * tylko te (konsultant: swoi klienci), `false` — zadne.
 */
export type ClientLinkRule = boolean | string[];

/**
 * Kontekst zadania: kod projektu albo klient z CRM (z szansa, jesli dotyczy).
 * Klient spoza zakresu dostaje sama nazwe, bez linku do 404.
 */
function ContextLabel({ task, canOpenClients }: { task: TaskRow; canOpenClients: ClientLinkRule }) {
  if (task.projectId) {
    return (
      <Link
        href={`/projects/${task.projectId}`}
        draggable={false}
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
      {task.clientId &&
      (canOpenClients === true ||
        (Array.isArray(canOpenClients) && canOpenClients.includes(task.clientId))) ? (
        <Link href={`/crm/clients/${task.clientId}`} draggable={false} className="hover:text-accent">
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

/** Typ danych przeciaganej karty — Firefox nie zacznie przeciagania bez `setData`. */
const DRAG_TYPE = "application/x-elevate-task";

/** Checkbox zamykajacy zadanie — ten sam wyglad co na karcie klienta w CRM. */
function DoneCheckbox({
  task,
  onToggleDone,
  className = "",
}: {
  task: TaskRow;
  onToggleDone: (task: TaskRow) => void;
  className?: string;
}) {
  const done = task.status === "DONE";
  return (
    <input
      type="checkbox"
      checked={done}
      onChange={() => onToggleDone(task)}
      aria-label={done ? `Otwórz ponownie: ${task.title}` : `Oznacz jako zrobione: ${task.title}`}
      title={done ? "Otwórz ponownie" : "Oznacz jako zrobione"}
      className={`h-4 w-4 shrink-0 cursor-pointer accent-[var(--accent)] ${className}`}
    />
  );
}

/** Strzalka przesuwajaca karte do sasiedniej kolumny tablicy. */
function MoveButton({
  direction,
  target,
  onMove,
}: {
  direction: "left" | "right";
  target: TaskStatus | null;
  onMove: (status: TaskStatus) => void;
}) {
  return (
    <MoveArrow
      direction={direction}
      targetLabel={target ? TASK_STATUS_LABEL[target] : null}
      onClick={() => target && onMove(target)}
    />
  );
}

function KanbanBoard({
  tasks,
  onMove,
  onToggleDone,
  currentUserId,
  canOpenClients,
}: {
  tasks: TaskRow[];
  onMove: (id: string, status: TaskStatus) => void;
  onToggleDone: (task: TaskRow) => void;
  currentUserId: string;
  canOpenClients: ClientLinkRule;
}) {
  // Przeciaganie: ktora karta jest w drodze i nad ktora kolumna wisi — do podswietlenia celu.
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [overColumn, setOverColumn] = useState<TaskStatus | null>(null);

  function endDrag() {
    setDraggingId(null);
    setOverColumn(null);
  }

  return (
    // Sciezki z minimum, nie `grid-cols-5` (minmax(0,1fr)): przy 1280 px piec kolumn
    // po 220 px sie nie miescilo i karty nachodzily na sasiednie kolumny.
    <div className="grid gap-3 overflow-x-auto md:grid-cols-[repeat(3,minmax(200px,1fr))] xl:grid-cols-[repeat(5,minmax(176px,1fr))]">
      {KANBAN_COLUMNS.map((column) => {
        const columnTasks = tasks.filter((t) => t.status === column);
        return (
          <div
            key={column}
            // Cala kolumna jest celem upuszczenia (siatka rozciaga ja do wysokosci najdluzszej).
            onDragOver={(e) => {
              // Tylko nasze karty, nie pliki ani zaznaczony tekst. Typ danych, nie stan
              // `draggingId` — pierwszy dragover potrafi przyjsc, zanim React zapisze stan,
              // i wtedy kolumna nie przyjmowala upuszczenia.
              if (!Array.from(e.dataTransfer.types).includes(DRAG_TYPE)) return;
              e.preventDefault();
              e.dataTransfer.dropEffect = "move";
              if (overColumn !== column) setOverColumn(column);
            }}
            onDragLeave={(e) => {
              // dragleave leci tez przy wejsciu na karte wewnatrz kolumny — te pomijamy.
              if (e.currentTarget.contains(e.relatedTarget as Node | null)) return;
              setOverColumn((c) => (c === column ? null : c));
            }}
            onDrop={(e) => {
              e.preventDefault();
              const id = e.dataTransfer.getData(DRAG_TYPE) || draggingId;
              endDrag();
              if (id) onMove(id, column);
            }}
            className={`min-w-0 pb-2 transition-colors ${
              overColumn === column ? "bg-accent-soft outline-2 outline-offset-2 outline-dashed outline-accent" : ""
            }`}
          >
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
                  onToggleDone={onToggleDone}
                  dragging={draggingId === task.id}
                  onDragStart={() => setDraggingId(task.id)}
                  onDragEnd={endDrag}
                  currentUserId={currentUserId}
                  canOpenClients={canOpenClients}
                />
              ))}
              {columnTasks.length === 0 && (
                <div className="rounded-xl border border-dashed border-border px-3 py-5 text-center text-[12px] text-muted">
                  {draggingId ? "upuść tutaj" : "pusto"}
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
  onToggleDone,
  dragging,
  onDragStart,
  onDragEnd,
  currentUserId,
  canOpenClients,
}: {
  task: TaskRow;
  onMove: (id: string, status: TaskStatus) => void;
  onToggleDone: (task: TaskRow) => void;
  dragging: boolean;
  onDragStart: () => void;
  onDragEnd: () => void;
  currentUserId: string;
  canOpenClients: ClientLinkRule;
}) {
  const overdue = isOverdue(task.dueDate, task.status);
  const done = task.status === "DONE";
  // Sasiednie kolumny tablicy — cele strzalek.
  const index = KANBAN_COLUMNS.indexOf(task.status as TaskStatus);
  const prev = index > 0 ? KANBAN_COLUMNS[index - 1] : null;
  const next = index >= 0 && index < KANBAN_COLUMNS.length - 1 ? KANBAN_COLUMNS[index + 1] : null;

  return (
    <div
      draggable
      onDragStart={(e) => {
        e.dataTransfer.setData(DRAG_TYPE, task.id);
        e.dataTransfer.effectAllowed = "move";
        onDragStart();
      }}
      onDragEnd={onDragEnd}
      className={`cursor-grab rounded-xl border border-border bg-surface p-3 shadow-card active:cursor-grabbing ${
        overdue ? OVERDUE_CARD : ""
      } ${dragging ? "opacity-40" : ""}`}
    >
      <div className="flex items-center justify-between gap-2">
        <div className="min-w-0">
          <ContextLabel task={task} canOpenClients={canOpenClients} />
        </div>
        <Pill tone={priorityTone(task.priority)}>{labelOf(PRIORITY_LABEL, task.priority)}</Pill>
      </div>
      <div className="mt-1.5 flex items-start gap-2">
        <DoneCheckbox task={task} onToggleDone={onToggleDone} className="mt-px" />
        <Link
          href={`/tasks/${task.id}`}
          draggable={false}
          className={`block min-w-0 text-[13px] font-medium leading-snug hover:text-accent ${
            done ? "text-muted line-through" : "text-ink"
          }`}
        >
          {task.title}
        </Link>
      </div>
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
      {/* Strzalki do sasiedniej kolumny i lista statusow — dziala tez na telefonie,
          gdzie przeciaganie nie wchodzi w gre. */}
      <div className="mt-2.5 flex items-center gap-1">
        <MoveButton direction="left" target={prev} onMove={(s) => onMove(task.id, s)} />
        <select
          value={task.status}
          onChange={(e) => onMove(task.id, e.target.value as TaskStatus)}
          aria-label={`Zmień status zadania ${task.code}`}
          className="h-[26px] min-w-0 flex-1 rounded-lg border border-border bg-bg px-2 py-0 text-[11.5px] text-ink-soft outline-none focus:border-accent"
        >
          {KANBAN_COLUMNS.map((s) => (
            <option key={s} value={s}>
              {TASK_STATUS_LABEL[s]}
            </option>
          ))}
        </select>
        <MoveButton direction="right" target={next} onMove={(s) => onMove(task.id, s)} />
      </div>
    </div>
  );
}

function TaskList({
  tasks,
  onToggleDone,
  currentUserId,
  canOpenClients,
}: {
  tasks: TaskRow[];
  onToggleDone: (task: TaskRow) => void;
  currentUserId: string;
  canOpenClients: ClientLinkRule;
}) {
  // Kolumna godzin tylko tam, gdzie sa zadania projektowe — sprzedazowe czasu nie maja.
  const showHours = tasks.some((t) => t.projectId !== null);
  return (
    <Card className="overflow-x-auto">
      <table className={`w-full text-[13px] ${showHours ? "min-w-[1000px]" : "min-w-[920px]"}`}>
        <thead>
          <tr className="border-b border-border bg-surface-2 text-left font-mono text-[10.5px] uppercase tracking-wider text-muted">
            <th className="w-10 py-3 pl-4 pr-0">
              <span className="sr-only">Zrobione</span>
            </th>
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
                {/* Czerwony pasek po terminie idzie na pierwsza komorke wiersza. */}
                <td className={`py-2.5 pl-4 pr-0 ${overdue ? "task-overdue-bar" : ""}`}>
                  <DoneCheckbox task={task} onToggleDone={onToggleDone} className="block" />
                </td>
                <td className="whitespace-nowrap px-4 py-2.5 font-mono text-[11px] text-muted">
                  <Link href={`/tasks/${task.id}`} className="hover:text-accent">
                    {task.code}
                  </Link>
                </td>
                <td className="min-w-[200px] px-4 py-2.5">
                  <Link
                    href={`/tasks/${task.id}`}
                    className={`hover:text-accent ${task.status === "DONE" ? "text-muted line-through" : "text-ink"}`}
                  >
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
                <td className="whitespace-nowrap px-4 py-2.5 text-ink-soft">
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
