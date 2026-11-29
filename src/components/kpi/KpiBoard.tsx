"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { KPI_CATEGORIES, KPI_CATEGORY_LABEL } from "@/lib/domain";
import { deltaTone, formatDelta, formatMetric, STARTER_KPIS } from "@/lib/kpi";
import type { KpiView } from "@/server/services/kpi";
import { readError } from "@/components/crm/Dialog";
import { KpiDialog } from "@/components/kpi/KpiDialog";
import { KpiEntriesDialog } from "@/components/kpi/KpiEntriesDialog";
import { Sparkline, StatusPill, plural } from "@/components/kpi/parts";

function KpiCard({
  kpi,
  onEdit,
  onEntries,
}: {
  kpi: KpiView;
  onEdit: () => void;
  onEntries: () => void;
}) {
  const manual = kpi.metric === "MANUAL";
  const delta =
    kpi.previous && kpi.previous.value !== null && kpi.value !== null ? kpi.value - kpi.previous.value : null;
  const tone = delta === null ? "neutral" : deltaTone(delta, kpi.direction);

  return (
    <div className="flex min-w-0 flex-col rounded-2xl border border-border bg-surface p-4 shadow-card">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="text-[13.5px] font-semibold leading-snug text-ink" title={kpi.metricDescription}>
            {kpi.name}
          </p>
          <p className="mt-0.5 font-mono text-[10.5px] uppercase tracking-wider text-muted">{kpi.rangeLabel}</p>
        </div>
        <button
          onClick={onEdit}
          className="shrink-0 rounded-md px-1.5 py-0.5 text-[11px] text-muted hover:bg-surface-2 hover:text-accent"
          aria-label={`Ustawienia wskaźnika ${kpi.name}`}
        >
          ustaw
        </button>
      </div>

      <div className="mt-2 flex flex-wrap items-end justify-between gap-x-2 gap-y-1">
        <p className="font-display text-[26px] font-black leading-none tabular-nums text-ink">
          {formatMetric(kpi.value, kpi.unit)}
        </p>
        <StatusPill status={kpi.status} paced={kpi.projected !== null} />
      </div>

      <p className="mt-2 text-[12px] text-muted">
        {kpi.target !== null ? (
          <>
            {kpi.direction === "DOWN" ? "limit" : "cel"}{" "}
            <span className="text-ink-soft">{formatMetric(kpi.target, kpi.unit)}</span>
          </>
        ) : (
          <button onClick={onEdit} className="text-accent hover:underline">
            ustaw cel
          </button>
        )}
        {kpi.projected !== null && (
          <>
            {" · "}tempo na koniec okresu{" "}
            <span className="text-ink-soft">{formatMetric(kpi.projected, kpi.unit)}</span>
          </>
        )}
      </p>

      {kpi.previous && (
        <p className="mt-1 text-[12px] text-muted">
          {delta === null ? (
            <>brak danych do porównania z {kpi.previous.label}</>
          ) : (
            <>
              <span
                aria-hidden
                className={tone === "good" ? "text-good" : tone === "crit" ? "text-crit" : "text-muted"}
              >
                {delta > 0 ? "▲" : delta < 0 ? "▼" : "■"}
              </span>{" "}
              <span className="text-ink-soft">{formatDelta(delta, kpi.unit)}</span> vs {kpi.previous.label}
              {kpi.previous.partial && " (ten sam moment okresu)"}
              <span className="sr-only">{tone === "good" ? " — poprawa" : tone === "crit" ? " — pogorszenie" : ""}</span>
            </>
          )}
        </p>
      )}

      {kpi.history.length > 1 && <Sparkline points={kpi.history} unit={kpi.unit} target={kpi.target} />}

      {(kpi.filterLabels.length > 0 || manual) && (
        <div className="mt-3 flex flex-wrap items-center gap-1.5">
          {kpi.filterLabels.map((f) => (
            <span key={f} className="rounded-full bg-surface-2 px-2 py-0.5 text-[10.5px] text-ink-soft">
              {f}
            </span>
          ))}
          {manual && (
            <button
              onClick={onEntries}
              className="rounded-full bg-accent-soft px-2.5 py-0.5 text-[11px] font-semibold text-accent hover:opacity-80"
            >
              + wpis ({kpi.entries.length})
            </button>
          )}
        </div>
      )}
    </div>
  );
}

/** Pulpit KPI — karty pogrupowane w sekcje, w kolejnosci z Ustawien. */
export function KpiBoard({ kpis, owners }: { kpis: KpiView[]; owners: { id: string; fullName: string }[] }) {
  const router = useRouter();
  const [editing, setEditing] = useState<KpiView | null>(null);
  const [creating, setCreating] = useState(false);
  const [entriesFor, setEntriesFor] = useState<KpiView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  const visible = kpis.filter((k) => k.isVisible);
  const hidden = kpis.length - visible.length;

  async function addStarter() {
    setPending(true);
    setError(null);
    const res = await fetch("/api/kpi/starter", { method: "POST" });
    setPending(false);
    if (!res.ok) {
      setError(await readError(res, "Nie udało się dodać zestawu startowego."));
      return;
    }
    router.refresh();
  }

  const refresh = () => {
    setEditing(null);
    setCreating(false);
    router.refresh();
  };

  // Okno wpisow czyta swieze dane z listy — po dodaniu wpisu widac go od razu.
  const entriesKpi = entriesFor ? (kpis.find((k) => k.id === entriesFor.id) ?? entriesFor) : null;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="max-w-[720px] text-[13px] text-muted">
          Wartości liczone na żywo z CRM, projektów i wpisów czasu. Dla trwającego miesiąca czy kwartału
          wskaźniki narastające oceniamy po tempie — prognozie na koniec okresu.
        </p>
        <button
          onClick={() => setCreating(true)}
          className="rounded-lg bg-accent-deep px-4 py-2 text-[13.5px] font-bold text-white hover:opacity-90"
        >
          Dodaj wskaźnik
        </button>
      </div>

      {error && (
        <p className="rounded-lg border border-crit bg-crit-soft px-3 py-2 text-[13px] text-crit">{error}</p>
      )}

      {kpis.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-border px-6 py-10 text-center">
          <p className="font-display text-[16px] font-bold text-ink">Pulpit jest pusty</p>
          <p className="mx-auto mt-1 max-w-[520px] text-[13px] text-muted">
            Zacznij od zestawu startowego: {STARTER_KPIS.length} wskaźników sprzedaży, klientów, finansów i
            zespołu, bez celów. Cele ustawisz potem na każdej karcie.
          </p>
          <div className="mt-4 flex justify-center gap-3">
            <button
              onClick={addStarter}
              disabled={pending}
              className="rounded-lg bg-accent-deep px-4 py-2 text-[13.5px] font-bold text-white hover:opacity-90 disabled:opacity-50"
            >
              {pending ? "Dodawanie…" : "Dodaj zestaw startowy"}
            </button>
            <button
              onClick={() => setCreating(true)}
              className="rounded-lg border border-border px-4 py-2 text-[13.5px] font-semibold text-ink-soft hover:bg-surface-2"
            >
              Własny wskaźnik
            </button>
          </div>
        </div>
      ) : (
        KPI_CATEGORIES.map((cat) => {
          const rows = visible.filter((k) => k.category === cat);
          if (rows.length === 0) return null;
          return (
            <section key={cat}>
              <h2 className="mb-2.5 font-mono text-[11px] uppercase tracking-wider text-muted">
                {KPI_CATEGORY_LABEL[cat]}
              </h2>
              <div className="grid gap-3.5 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
                {rows.map((k) => (
                  <KpiCard key={k.id} kpi={k} onEdit={() => setEditing(k)} onEntries={() => setEntriesFor(k)} />
                ))}
              </div>
            </section>
          );
        })
      )}

      {hidden > 0 && (
        <p className="text-[12.5px] text-muted">
          {plural(hidden, "1 wskaźnik jest ukryty", `${hidden} wskaźniki są ukryte`, `${hidden} wskaźników jest ukrytych`)}{" "}
          —{" "}
          <Link href="/kpi?zakladka=ustawienia" className="text-accent hover:underline">
            pokaż w Ustawieniach
          </Link>
        </p>
      )}

      {(creating || editing) && (
        <KpiDialog
          initial={editing ?? undefined}
          owners={owners}
          onClose={() => {
            setEditing(null);
            setCreating(false);
          }}
          onSaved={refresh}
        />
      )}

      {entriesKpi && (
        <KpiEntriesDialog kpi={entriesKpi} onClose={() => setEntriesFor(null)} onChanged={() => router.refresh()} />
      )}
    </div>
  );
}
