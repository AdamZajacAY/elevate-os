"use client";

import { useState } from "react";
import { Dialog, dialogField, dialogLabel, readError } from "@/components/crm/Dialog";
import { DateField } from "@/components/ui/DateField";
import { KPI_AGGREGATION_LABEL, labelOf } from "@/lib/domain";
import { formatDate } from "@/lib/format";
import { formatMetric } from "@/lib/kpi";
import type { KpiView } from "@/server/services/kpi";

function today(): string {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** Wpisy wskaznika recznego — dodawanie i historia. */
export function KpiEntriesDialog({
  kpi,
  onClose,
  onChanged,
}: {
  kpi: KpiView;
  onClose: () => void;
  onChanged: () => void;
}) {
  const [date, setDate] = useState(today());
  const [value, setValue] = useState("");
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function add(e: React.FormEvent) {
    e.preventDefault();
    setPending(true);
    setError(null);
    const res = await fetch(`/api/kpi/${kpi.id}/entries`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ date, value, note: note.trim() || null }),
    });
    setPending(false);
    if (!res.ok) {
      setError(await readError(res, "Nie udało się zapisać wpisu."));
      return;
    }
    setValue("");
    setNote("");
    onChanged();
  }

  async function remove(id: string) {
    if (!window.confirm("Usunąć ten wpis?")) return;
    const res = await fetch(`/api/kpi/entries/${id}`, { method: "DELETE" });
    if (!res.ok) {
      setError(await readError(res, "Nie udało się usunąć wpisu."));
      return;
    }
    onChanged();
  }

  return (
    <Dialog title={`Wpisy: ${kpi.name}`} onClose={onClose}>
      <p className="mt-2 text-[12.5px] text-muted">
        Wartość na pulpicie: {labelOf(KPI_AGGREGATION_LABEL, kpi.aggregation ?? "SUM").toLowerCase()} (
        {kpi.rangeLabel}).
      </p>

      <form onSubmit={add} className="mt-4 grid gap-3 sm:grid-cols-[150px_1fr]">
        <label className="block">
          <span className={dialogLabel}>Data</span>
          <DateField value={date} onChange={(e) => setDate(e.target.value)} required className={dialogField} />
        </label>
        <label className="block">
          <span className={dialogLabel}>Wartość</span>
          <input
            value={value}
            onChange={(e) => setValue(e.target.value)}
            inputMode="decimal"
            required
            className={dialogField}
          />
        </label>
        <label className="block sm:col-span-2">
          <span className={dialogLabel}>Komentarz (opcjonalnie)</span>
          <input value={note} onChange={(e) => setNote(e.target.value)} className={dialogField} />
        </label>
        <div className="sm:col-span-2">
          <button
            type="submit"
            disabled={pending}
            className="rounded-lg bg-accent-deep px-4 py-2 text-[13.5px] font-bold text-on-accent hover:opacity-90 disabled:opacity-50"
          >
            {pending ? "Zapisywanie…" : "Dodaj wpis"}
          </button>
        </div>
      </form>

      {error && (
        <p className="mt-3 rounded-lg border border-crit bg-crit-soft px-3 py-2 text-[13px] text-crit">{error}</p>
      )}

      <div className="mt-5 border-t border-border pt-4">
        {kpi.entries.length === 0 ? (
          <p className="text-[13px] text-muted">Brak wpisów.</p>
        ) : (
          <ul className="space-y-1.5">
            {kpi.entries.map((e) => (
              <li key={e.id} className="flex items-baseline gap-3 text-[13px]">
                <span className="w-[92px] shrink-0 font-mono text-[11.5px] text-muted">{formatDate(e.date)}</span>
                <span className="w-[110px] shrink-0 font-semibold tabular-nums text-ink">
                  {formatMetric(e.value, kpi.unit)}
                </span>
                <span className="min-w-0 flex-1 truncate text-ink-soft" title={e.note ?? undefined}>
                  {e.note ?? ""}
                  {e.authorName && <span className="ml-1.5 text-[11.5px] text-muted">· {e.authorName}</span>}
                </span>
                <button onClick={() => remove(e.id)} className="shrink-0 text-[11px] text-muted hover:text-crit">
                  usuń
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </Dialog>
  );
}
