"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Card, CardHeader } from "@/components/ui/Card";
import { Pill, priorityTone } from "@/components/ui/Pill";
import { EmptyState } from "@/components/ui/EmptyState";
import { readError } from "@/components/crm/Dialog";
import { PRIORITY_LABEL, TASK_STATUS_LABEL, labelOf } from "@/lib/domain";
import { CRM_FILTER, isOverdue, isScheduledKind, laterOccurrences } from "@/lib/tasks";
import { OverdueBadge, OVERDUE_ROW } from "@/components/tasks/Overdue";
import { RecurringTag, TaskKindIcon } from "@/components/tasks/TaskKind";
import { WhenLines } from "@/components/tasks/When";
import {
  CrmTaskDialog,
  type CrmTaskContext,
  type CrmUser,
} from "@/components/crm/CrmTaskDialog";

export type CrmTaskRow = {
  id: string;
  code: string;
  kind: string;
  title: string;
  status: string;
  priority: string;
  startAt: string | null;
  dueDate: string | null;
  hasTime: boolean;
  location: string | null;
  contactName: string | null;
  assigneeName: string | null;
  collaboratorNames: string[];
  opportunityId: string | null;
  opportunityTitle: string | null;
  seriesId: string | null;
  /** Opis reguly serii ("co tydzień w pn") albo null. */
  seriesLabel: string | null;
};

/** "1 otwarte", "3 otwarte", "5 otwartych". */
function openWord(n: number): string {
  const last = n % 10;
  const lastTwo = n % 100;
  if (n === 1) return "otwarte";
  return last >= 2 && last <= 4 && (lastTwo < 12 || lastTwo > 14) ? "otwarte" : "otwartych";
}

/** Kiedy liczy sie do kolejnosci: spotkanie wg poczatku, zadanie wg terminu ("do"). */
function sortKey(t: CrmTaskRow): string | null {
  return isScheduledKind(t.kind) ? (t.startAt ?? t.dueDate) : t.dueDate;
}

/** Otwarte wg terminu (bez terminu na koncu), zamkniete od najswiezszych. */
function byDue(a: CrmTaskRow, b: CrmTaskRow): number {
  const ka = sortKey(a);
  const kb = sortKey(b);
  if (!ka && !kb) return 0;
  if (!ka) return 1;
  if (!kb) return -1;
  return ka.localeCompare(kb);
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
  /** Rodzaj pozycji, z ktorym otwarto okno — null = zamkniete. */
  const [dialogKind, setDialogKind] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Z serii widac najblizsze wystapienie; dalsze sa policzone przy nim, nie wypisane.
  const { hidden, laterCount } = laterOccurrences(rows);
  const open = rows.filter((t) => t.status !== "DONE" && !hidden.has(t.id)).sort(byDue);
  const done = rows.filter((t) => t.status === "DONE");
  const overdueCount = open.filter((t) => isOverdue(t.dueDate, t.status)).length;
  const meetingsCount = open.filter((t) => isScheduledKind(t.kind)).length;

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
    const scheduled = isScheduledKind(t.kind);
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
            {scheduled && (
              <span className="text-accent" title={t.kind === "CALL" ? "Call" : "Spotkanie"}>
                <TaskKindIcon kind={t.kind} />
                <span className="sr-only">{t.kind === "CALL" ? "Call:" : "Spotkanie:"}</span>
              </span>
            )}
            <Link
              href={`/tasks/${t.id}`}
              className={`min-w-0 text-[13.5px] hover:text-accent ${isDone ? "text-muted line-through" : "text-ink"}`}
            >
              {t.title}
            </Link>
            {overdue && <OverdueBadge dueDate={t.dueDate} />}
            {!isDone && <RecurringTag label={t.seriesLabel} />}
            {!isDone && laterCount.get(t.id) && (
              <span className="text-[11px] text-muted">+{laterCount.get(t.id)} zaplanowane dalej</span>
            )}
          </div>
          {scheduled && (t.contactName || t.location) && (
            <p className="mt-0.5 truncate text-[12px] text-ink-soft">
              {t.contactName && <>z: {t.contactName}</>}
              {t.contactName && t.location && " · "}
              {t.location}
            </p>
          )}
          <div className="mt-0.5 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[11.5px] text-muted">
            <span className="font-mono text-[10.5px]">{t.code}</span>
            {t.opportunityTitle && (
              <span
                title={`Szansa: ${t.opportunityTitle}`}
                className="inline-block max-w-[220px] truncate bg-accent-soft px-2 py-px text-[10.5px] font-semibold text-accent"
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
          <span
            className={`text-right font-mono text-[11px] ${overdue ? "font-semibold text-crit" : scheduled && !isDone ? "text-ink-soft" : "text-muted"}`}
          >
            <WhenLines startAt={t.startAt} dueDate={t.dueDate} hasTime={t.hasTime} />
          </span>
        </div>
      </li>
    );
  }

  return (
    <Card>
      <CardHeader
        title="Zadania i spotkania"
        subtitle={
          open.length === 0
            ? "Nic otwartego"
            : `${open.length} ${openWord(open.length)}${meetingsCount > 0 ? ` · spotkania i calle: ${meetingsCount}` : ""}${overdueCount > 0 ? ` · ${overdueCount} po terminie` : ""}`
        }
        action={
          <Link
            href={`/tasks?projekt=${CRM_FILTER}&widok=lista`}
            className="whitespace-nowrap text-[12.5px] font-semibold text-accent"
          >
            Wszystkie w CRM →
          </Link>
        }
      />

      {/* Trzy przyciski w osobnym pasku, nie w naglowku — na telefonie sciskaly tytul karty.
          Bez prawa do zadan ogolnych i bez otwartej szansy nie ma gdzie zalozyc zadania. */}
      {((context.allowGeneral ?? true) || context.opportunities.length > 0) && (
      <div className="flex flex-wrap items-center gap-2 border-b border-border px-5 py-3">
        <span className="mr-1 font-mono text-[10.5px] uppercase tracking-wider text-muted">Dodaj</span>
        {(["TASK", "MEETING", "CALL"] as const).map((k) => (
          <button
            key={k}
            onClick={() => setDialogKind(k)}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-[12.5px] font-bold ${
              k === "TASK"
                ? "bg-accent-deep text-on-accent hover:opacity-90"
                : "border border-border text-ink-soft hover:border-accent hover:text-accent"
            }`}
          >
            <TaskKindIcon kind={k} />
            {k === "TASK" ? "Zadanie" : k === "MEETING" ? "Spotkanie" : "Call"}
          </button>
        ))}
      </div>
      )}

      {error && (
        <p className="mx-3 mt-3 rounded-lg border border-crit bg-crit-soft px-3 py-2 text-[13px] text-crit">
          {error}
        </p>
      )}

      <div className="p-3">
        {open.length === 0 ? (
          <EmptyState
            title="Brak otwartych zadań i spotkań"
            hint="Dodaj zadanie, spotkanie albo call — trafi do opiekuna klienta albo szansy i na jego listę „Moje zadania”."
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

      {dialogKind && (
        <CrmTaskDialog
          context={context}
          defaultKind={dialogKind}
          users={users}
          currentUser={currentUser}
          onClose={() => setDialogKind(null)}
          onCreated={() => {
            setDialogKind(null);
            router.refresh();
          }}
        />
      )}
    </Card>
  );
}
