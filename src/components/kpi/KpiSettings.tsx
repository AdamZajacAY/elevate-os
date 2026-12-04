"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Card, CardHeader } from "@/components/ui/Card";
import { Pill } from "@/components/ui/Pill";
import { readError } from "@/components/crm/Dialog";
import { KPI_CATEGORIES, KPI_CATEGORY_LABEL, KPI_PERIOD_LABEL, labelOf } from "@/lib/domain";
import {
  KPI_SUGGESTIONS,
  MANUAL_METRIC,
  METRICS,
  STARTER_KPIS,
  formatMetric,
  isMetricKey,
  type KpiSuggestion,
} from "@/lib/kpi";
import type { KpiView } from "@/server/services/kpi";
import { KpiDialog } from "@/components/kpi/KpiDialog";
import { KpiEntriesDialog } from "@/components/kpi/KpiEntriesDialog";

/** Czy sugestia jest juz na pulpicie — ta sama metryka i kanal, a reczna po nazwie. */
function isTaken(s: KpiSuggestion, kpis: KpiView[]): boolean {
  if (s.metric === MANUAL_METRIC) return kpis.some((k) => k.name.toLowerCase() === s.name.toLowerCase());
  return kpis.some(
    (k) =>
      k.metric === s.metric &&
      (k.filterSource ?? null) === (s.filterSource ?? null) &&
      !k.filterServiceType &&
      !k.filterOwnerId,
  );
}

export function KpiSettings({ kpis, owners }: { kpis: KpiView[]; owners: { id: string; fullName: string }[] }) {
  const router = useRouter();
  const [rows, setRows] = useState(kpis);
  useEffect(() => setRows(kpis), [kpis]);

  const [editing, setEditing] = useState<KpiView | null>(null);
  const [preset, setPreset] = useState<KpiSuggestion | null>(null);
  const [creating, setCreating] = useState(false);
  const [entriesFor, setEntriesFor] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  /** Kolejnosc globalna = sekcje w ustalonym porzadku, w sekcji wg pozycji. */
  const ordered = KPI_CATEGORIES.flatMap((cat) =>
    rows.filter((k) => k.category === cat).sort((a, b) => a.position - b.position),
  );

  async function move(id: string, dir: -1 | 1) {
    const kpi = ordered.find((k) => k.id === id);
    if (!kpi) return;
    const section = ordered.filter((k) => k.category === kpi.category);
    const idx = section.findIndex((k) => k.id === id);
    const swapWith = section[idx + dir];
    if (!swapWith) return;

    const ids = ordered.map((k) => k.id);
    const a = ids.indexOf(kpi.id);
    const b = ids.indexOf(swapWith.id);
    [ids[a], ids[b]] = [ids[b], ids[a]];

    const before = rows;
    setRows((prev) => prev.map((k) => ({ ...k, position: ids.indexOf(k.id) })));
    setError(null);
    const res = await fetch("/api/kpi/reorder", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ids }),
    });
    if (!res.ok) {
      setRows(before);
      setError(await readError(res, "Nie udało się zmienić kolejności."));
      return;
    }
    router.refresh();
  }

  async function toggleVisible(kpi: KpiView) {
    const before = rows;
    setRows((prev) => prev.map((k) => (k.id === kpi.id ? { ...k, isVisible: !k.isVisible } : k)));
    setError(null);
    const res = await fetch(`/api/kpi/${kpi.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ isVisible: !kpi.isVisible }),
    });
    if (!res.ok) {
      setRows(before);
      setError(await readError(res, "Nie udało się zapisać widoczności."));
      return;
    }
    router.refresh();
  }

  async function addStarter() {
    setError(null);
    const res = await fetch("/api/kpi/starter", { method: "POST" });
    if (!res.ok) {
      setError(await readError(res, "Nie udało się dodać zestawu startowego."));
      return;
    }
    router.refresh();
  }

  const suggestions = KPI_SUGGESTIONS.filter((s) => !isTaken(s, rows));
  const starterMissing = STARTER_KPIS.filter(
    (s) => !rows.some((k) => k.metric === s.metric && !k.filterSource && !k.filterServiceType && !k.filterOwnerId),
  ).length;
  const entriesKpi = entriesFor ? kpis.find((k) => k.id === entriesFor) : null;

  const closeDialogs = () => {
    setEditing(null);
    setPreset(null);
    setCreating(false);
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="max-w-[720px] text-[13px] text-muted">
          Kolejność i widoczność kart na pulpicie, cele, okresy i filtry. Usunięcie wskaźnika nie zabiera żadnych
          danych źródłowych — tylko kartę i jej wpisy ręczne.
        </p>
        <div className="flex gap-2">
          {starterMissing > 0 && (
            <button
              onClick={addStarter}
              className="rounded-lg border border-border px-4 py-2 text-[13.5px] font-semibold text-ink-soft hover:bg-surface-2"
            >
              Uzupełnij zestaw startowy ({starterMissing})
            </button>
          )}
          <button
            onClick={() => setCreating(true)}
            className="rounded-lg bg-accent-deep px-4 py-2 text-[13.5px] font-bold text-on-accent hover:opacity-90"
          >
            Dodaj wskaźnik
          </button>
        </div>
      </div>

      {error && (
        <p className="rounded-lg border border-crit bg-crit-soft px-3 py-2 text-[13px] text-crit">{error}</p>
      )}

      <Card className="overflow-x-auto">
        <CardHeader title="Wskaźniki" subtitle={`${rows.length} na liście · ${rows.filter((k) => k.isVisible).length} widocznych`} />
        {rows.length === 0 ? (
          <p className="p-5 text-[13px] text-muted">Brak wskaźników — dodaj zestaw startowy albo własny.</p>
        ) : (
          <table className="w-full min-w-[860px] text-[13px]">
            <thead>
              <tr className="border-b border-border bg-surface-2 text-left font-mono text-[10.5px] uppercase tracking-wider text-muted">
                <th className="w-[72px] px-4 py-3">Kolejność</th>
                <th className="px-4 py-3">Wskaźnik</th>
                <th className="px-4 py-3">Okres</th>
                <th className="px-4 py-3 text-right">Wartość</th>
                <th className="px-4 py-3 text-right">Cel</th>
                <th className="px-4 py-3 text-center">Na pulpicie</th>
                <th className="px-4 py-3" />
              </tr>
            </thead>
            {KPI_CATEGORIES.map((cat) => {
              const section = ordered.filter((k) => k.category === cat);
              if (section.length === 0) return null;
              return (
                <tbody key={cat}>
                  <tr className="border-b border-border">
                    <td colSpan={7} className="bg-bg px-4 py-1.5 font-mono text-[10.5px] uppercase tracking-wider text-muted">
                      {KPI_CATEGORY_LABEL[cat]}
                    </td>
                  </tr>
                  {section.map((k, i) => (
                    <tr key={k.id} className="border-b border-border last:border-0 hover:bg-surface-2">
                      <td className="px-4 py-2">
                        <div className="flex gap-1">
                          <button
                            onClick={() => move(k.id, -1)}
                            disabled={i === 0}
                            aria-label={`Przesuń ${k.name} wyżej`}
                            className="rounded border border-border px-1.5 text-[11px] text-ink-soft hover:bg-surface disabled:opacity-30"
                          >
                            ↑
                          </button>
                          <button
                            onClick={() => move(k.id, 1)}
                            disabled={i === section.length - 1}
                            aria-label={`Przesuń ${k.name} niżej`}
                            className="rounded border border-border px-1.5 text-[11px] text-ink-soft hover:bg-surface disabled:opacity-30"
                          >
                            ↓
                          </button>
                        </div>
                      </td>
                      <td className="px-4 py-2">
                        <span className="block text-ink">{k.name}</span>
                        {/* Podpis tylko, gdy cos dodaje — nazwa rowna metryce bez filtrow by sie powtarzala. */}
                        {(k.metric === MANUAL_METRIC || k.name !== k.metricLabel || k.filterLabels.length > 0) && (
                          <span className="block text-[11.5px] text-muted">
                            {[k.metric === MANUAL_METRIC ? "ręczny" : k.metricLabel, ...k.filterLabels].join(" · ")}
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-2 text-ink-soft">
                        {k.periodic ? labelOf(KPI_PERIOD_LABEL, k.period) : "stan na dziś"}
                      </td>
                      <td className="px-4 py-2 text-right font-mono text-[12px] text-ink">
                        {formatMetric(k.value, k.unit)}
                      </td>
                      <td className="px-4 py-2 text-right font-mono text-[12px] text-ink-soft">
                        {k.target === null ? "—" : `${k.direction === "DOWN" ? "≤ " : "≥ "}${formatMetric(k.target, k.unit)}`}
                      </td>
                      <td className="px-4 py-2 text-center">
                        <input
                          type="checkbox"
                          checked={k.isVisible}
                          onChange={() => toggleVisible(k)}
                          aria-label={`Pokazuj ${k.name} na pulpicie`}
                        />
                      </td>
                      <td className="px-4 py-2 text-right">
                        <span className="inline-flex gap-3 text-[12px]">
                          {k.metric === MANUAL_METRIC && (
                            <button onClick={() => setEntriesFor(k.id)} className="text-accent hover:underline">
                              wpisy ({k.entries.length})
                            </button>
                          )}
                          <button onClick={() => setEditing(k)} className="text-accent hover:underline">
                            edytuj
                          </button>
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              );
            })}
          </table>
        )}
      </Card>

      {suggestions.length > 0 && (
        <Card>
          <CardHeader
            title="Sugerowane wskaźniki"
            subtitle="Warte dołożenia ponad zestaw startowy — kliknij, żeby ustawić cel i dodać"
          />
          <div className="grid gap-px bg-border md:grid-cols-2">
            {suggestions.map((s) => (
              <button
                key={s.name}
                onClick={() => setPreset(s)}
                className="flex flex-col items-start gap-1 bg-surface px-5 py-4 text-left hover:bg-surface-2"
              >
                <span className="flex flex-wrap items-center gap-2">
                  <span className="text-[13.5px] font-semibold text-ink">{s.name}</span>
                  <Pill tone={s.metric === MANUAL_METRIC ? "warn" : "accent"}>
                    {s.metric === MANUAL_METRIC
                      ? "wpisy ręczne"
                      : isMetricKey(s.metric) && METRICS[s.metric].periodic
                        ? "z danych"
                        : "z danych · stan na dziś"}
                  </Pill>
                </span>
                <span className="text-[12.5px] leading-relaxed text-muted">{s.why}</span>
              </button>
            ))}
            {/* Wyrownanie siatki — przy nieparzystej liczbie puste pole mialo kolor obramowania. */}
            {suggestions.length % 2 === 1 && <div className="hidden bg-surface md:block" />}
          </div>
        </Card>
      )}

      {(creating || editing || preset) && (
        <KpiDialog
          initial={editing ?? undefined}
          preset={preset ?? undefined}
          owners={owners}
          onClose={closeDialogs}
          onSaved={() => {
            closeDialogs();
            router.refresh();
          }}
        />
      )}

      {entriesKpi && (
        <KpiEntriesDialog kpi={entriesKpi} onClose={() => setEntriesFor(null)} onChanged={() => router.refresh()} />
      )}
    </div>
  );
}
