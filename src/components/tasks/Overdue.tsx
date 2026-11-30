import { daysOverdue } from "@/lib/tasks";

/**
 * Etykieta "po terminie" — towarzyszy czerwonemu podswietleniu wiersza
 * (`task-overdue` w globals.css), zeby stan nie byl komunikowany samym kolorem.
 * Tekst w kolorze powierzchni, nie bialy: w ciemnym motywie czerwien jest jasniejsza
 * i biel mialaby za slaby kontrast.
 */
export function OverdueBadge({ dueDate }: { dueDate: string | Date | null }) {
  const days = daysOverdue(dueDate);
  return (
    <span className="inline-flex shrink-0 items-center whitespace-nowrap rounded-full bg-crit px-2 py-0.5 text-[10px] font-bold text-surface">
      po terminie{days > 0 ? ` · ${days} ${days === 1 ? "dzień" : "dni"}` : ""}
    </span>
  );
}

/** Klasy wiersza listy po terminie: podswietlenie + pasek na lewej krawedzi. */
export const OVERDUE_ROW = "task-overdue task-overdue-bar";
/** Klasy karty po terminie (kanban, pipeline): podswietlenie + czerwona ramka. */
export const OVERDUE_CARD = "task-overdue border-crit!";
