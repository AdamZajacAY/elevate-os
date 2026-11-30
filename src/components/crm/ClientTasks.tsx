"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Card, CardHeader } from "@/components/ui/Card";
import { Pill, priorityTone } from "@/components/ui/Pill";
import { EmptyState } from "@/components/ui/EmptyState";
import { readError } from "@/components/crm/Dialog";
import { PRIORITY_LABEL, TASK_STATUS_LABEL, labelOf } from "@/lib/domain";
import { formatDate } from "@/lib/format";
import { CRM_FILTER, isOverdue } from "@/lib/tasks";
import { OverdueBadge, OVERDUE_ROW } from "@/components/tasks/Overdue";
import {
  CrmTaskDialog,
  type CrmTaskContext,
  type CrmUser,
} from "@/components/crm/CrmTaskDialog";

export type CrmTaskRow = {
  id: string;
  code: string;
  title: string;
  status: string;
  priority: string;
  dueDate: string | null;
  assigneeName: string | null;
  collaboratorNames: string[];
  opportunityId: string | null;
  opportunityTitle: string | null;
};

/** Otwarte wg terminu (bez terminu na koncu), zamkniete od najswiezszych. */
function byDue(a: CrmTaskRow, b: CrmTaskRow): number {
  if (!a.dueDate && !b.dueDate) return 0;
  if (!a.dueDate) return 1;
  if (!b.dueDate) return -1;
  return a.dueDate.localeCompare(b.dueDate);
}

/**
 * Zadania sprzedazowe na karcie klienta — dotyczace klienta ogolnie i jego szans.
 * Te same zadania sa na tablicy "Zadania" (filtr CRM) i w "Moich zadaniach"
 * wykonawcy oraz wspolpracownikow — to jeden rekord, nie kopia.
 */
export function ClientTasks({
  tasks,
  context,
  users,
  currentUser,
}: {
  tasks: CrmTaskRow[];
  context: CrmTaskContext;
  users: CrmUser[];
  currentUser: { id: string; isAdmin: boolean };
}) {
  const router = useRouter();
  const [rows, setRows] = useState(tasks);
  useEffect(() => setRows(tasks), [tasks]);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const open = rows.filter((t) => t.status !== "DONE").sort(byDue);
  const done = rows.filter((t) => t.status === "DONE");
  const overdueCount = open.filter((t) => isOverdue(t.dueDate, t.status)).length;

  /** Odhaczenie zadania wprost z listy — optymistycznie, z cofnieciem przy odmowie. */
  async function toggleDone(task: CrmTaskRow) {
    const status = task.status === "DONE" ? "TODO" : "DONE";
    const before = rows;
    setRows((prev) => prev.map((t) => (t.id === task.id ? { ...t, status } : t)));
    setError(null);
    const res = await fetch(`/api/tasks/${task.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status }),
    });
    if (!res.ok) {
      setRows(before);
      setError(await readError(res, "Nie udało się zmienić statusu zadania."));
      return;
    }
    router.refresh();
  }

  function renderRow(t: CrmTaskRow) {
    const overdue = isOverdue(t.dueDate, t.status);
    const isDone = t.status === "DONE";
    return (
      <li
        key={t.id}
        className={`flex items-start gap-3 rounded-xl px-2.5 py-2 hover:bg-surface-2 ${overdue ? OVERDUE_ROW : ""}`}
      >
        <input
          type="checkbox"
          checked={isDone}
          onChange={() => toggleDone(t)}
          aria-label={isDone ? `Otwórz ponownie: ${t.title}` : `Oznacz jako zrobione: ${t.title}`}
          className="mt-1 h-4 w-4 shrink-0 accent-[var(--accent)]"
        />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <Link
              href={`/tasks/${t.id}`}
              className={`min-w-0 text-[13.5px] hover:text-accent ${isDone ? "text-muted line-through" : "text-ink"}`}
            >
              {t.title}
            </Link>
            {overdue && <OverdueBadge dueDate={t.dueDate} />}
          </div>
          <div className="mt-0.5 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[11.5px] text-muted">
            <span className="font-mono text-[10.5px]">{t.code}</span>
            {t.opportunityTitle && (
              <span
                title={`Szansa: ${t.opportunityTitle}`}
                className="inline-block max-w-[220px] truncate rounded-full bg-accent-soft px-2 py-px text-[10.5px] font-semibold text-accent"
              >
                {t.opportunityTitle}
              </span>
            )}
            <span>
              {t.assigneeName ?? "nieprzypisane"}
              {t.collaboratorNames.length > 0 && (
                <span title={`Współpracują: ${t.collaboratorNames.join(", ")}`}>
                  {" "}
                  + {t.collaboratorNames.length}{" "}
                  {t.collaboratorNames.length === 1 ? "współpracownik" : "współpracowników"}
                </span>
              )}
            </span>
            {!isDone && t.status !== "TODO" && <span>{labelOf(TASK_STATUS_LABEL, t.status)}</span>}
          </div>
        </div>
        <div className="flex shrink-0 flex-col items-end gap-1">
          <Pill tone={priorityTone(t.priority)}>{labelOf(PRIORITY_LABEL, t.priority)}</Pill>
          <span className={`font-mono text-[11px] ${overdue ? "font-semibold text-crit" : "text-muted"}`}>
            {t.dueDate ? formatDate(t.dueDate) : "bez terminu"}
          </span>
        </div>
      </li>
    );
  }

  return (
    <Card>
      <CardHeader
        title="Zadania"
        subtitle={
          open.length === 0
            ? "Nic otwartego"
            : `${open.length} otwartych${overdueCount > 0 ? ` · ${overdueCount} po terminie` : ""}`
        }
        action={
          <span className="flex flex-wrap items-center justify-end gap-x-3 gap-y-1.5">
            <Link href={`/tasks?projekt=${CRM_FILTER}&widok=lista`} className="text-[12.5px] font-semibold text-accent">
              Wszystkie zadania CRM →
            </Link>
            <button
              onClick={() => setDialogOpen(true)}
              className="rounded-lg bg-accent-deep px-3 py-1.5 text-[12.5px] font-bold text-white hover:opacity-90"
            >
              Dodaj zadanie
            </button>
          </span>
        }
      />

      {error && (
        <p className="mx-3 mt-3 rounded-lg border border-crit bg-crit-soft px-3 py-2 text-[13px] text-crit">
          {error}
        </p>
      )}

      <div className="p-3">
        {open.length === 0 ? (
          <EmptyState
            title="Brak otwartych zadań"
            hint="Dodaj zadanie — trafi do opiekuna klienta albo szansy i na jego listę „Moje zadania”."
          />
        ) : (
          <ul className="space-y-1">{open.map(renderRow)}</ul>
        )}

        {done.length > 0 && (
          <details className="mt-2 rounded-xl border border-border">
            <summary className="cursor-pointer px-3 py-2 text-[12.5px] font-semibold text-ink-soft">
              Zamknięte ({done.length})
            </summary>
            <ul className="space-y-1 p-2 pt-0">{done.map(renderRow)}</ul>
          </details>
        )}
      </div>

      {dialogOpen && (
        <CrmTaskDialog
          context={context}
          users={users}
          currentUser={currentUser}
          onClose={() => setDialogOpen(false)}
          onCreated={() => {
            setDialogOpen(false);
            router.refresh();
          }}
        />
      )}
    </Card>
  );
}
