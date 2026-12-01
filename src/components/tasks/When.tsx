import { whenParts } from "@/lib/tasks";

/** Termin w dwoch liniach: dzien, pod nim godziny. Kolor i rozmiar daje rodzic. */
export function WhenLines({
  startAt,
  dueDate,
  hasTime,
  empty = "bez terminu",
}: {
  startAt: Date | string | null;
  dueDate: Date | string | null;
  hasTime: boolean;
  /** Napis, gdy nie ma zadnej daty. */
  empty?: string;
}) {
  if (!startAt && !dueDate) return <>{empty}</>;
  const { main, sub } = whenParts(startAt, dueDate, hasTime);
  return (
    <>
      <span className="block whitespace-nowrap">{main}</span>
      {sub && <span className="block whitespace-nowrap">{sub}</span>}
    </>
  );
}
