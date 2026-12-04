"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Pill } from "@/components/ui/Pill";
import { readError } from "@/components/crm/Dialog";
import { CHECKIN_CONFIDENCE_LABEL, labelOf } from "@/lib/domain";
import { formatDate } from "@/lib/format";
import { formatMetric } from "@/lib/kpi";
import type { KeyResultView, ObjectiveView } from "@/server/services/kpi";
import { CheckInDialog, KeyResultDialog, ObjectiveDialog } from "@/components/kpi/OkrDialogs";
import { ProgressBar, formatPct, statusTone } from "@/components/kpi/parts";

const CONFIDENCE_TONE: Record<string, "good" | "warn" | "crit"> = {
  ON_TRACK: "good",
  AT_RISK: "warn",
  OFF_TRACK: "crit",
};

type DialogState =
  | { kind: "objective"; objective?: ObjectiveView }
  | { kind: "keyResult"; objective: ObjectiveView; keyResult?: KeyResultView }
  | { kind: "checkIn"; keyResult: KeyResultView }
  | null;

function KeyResultRow({
  kr,
  closed,
  onCheckIn,
  onEdit,
  onDelete,
}: {
  kr: KeyResultView;
  closed: boolean;
  onCheckIn: () => void;
  onEdit: () => void;
  onDelete: () => void;
}) {
  const last = kr.checkIns[0];
  const tone = statusTone(kr.tone);

  return (
    <li className="px-5 py-3.5">
      <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-1">
        <div className="min-w-0 flex-1">
          <p className="text-[13.5px] font-medium text-ink">{kr.title}</p>
          <p className="mt-0.5 text-[11.5px] text-muted">
            {kr.kind === "METRIC" ? `z danych: ${kr.metricLabel}` : "ręczny"}
            {kr.filterLabels.length > 0 && ` · ${kr.filterLabels.join(" · ")}`}
            {kr.weight !== 1 && ` · waga ${kr.weight}`}
            {kr.frozen && " · wynik zamrożony przy zamknięciu"}
          </p>
        </div>
        <div className="text-right">
          <p className="font-mono text-[12.5px] tabular-nums text-ink">
            {formatMetric(kr.value, kr.unit)}{" "}
            <span className="text-muted">/ {formatMetric(kr.targetValue, kr.unit)}</span>
          </p>
          <p className="font-mono text-[10.5px] text-muted">start {formatMetric(kr.startValue, kr.unit)}</p>
        </div>
      </div>

      <div className="mt-2 flex items-center gap-3">
        <div className="flex-1">
          <ProgressBar progress={kr.progress} tone={tone} size="sm" />
        </div>
        <span className="w-11 text-right font-mono text-[12px] font-semibold tabular-nums text-ink">
          {formatPct(kr.progress)}
        </span>
      </div>

      <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 flex-wrap items-center gap-2 text-[12px] text-muted">
          {last ? (
            <>
              <Pill tone={CONFIDENCE_TONE[last.confidence] ?? "neutral"} dot>
                {labelOf(CHECKIN_CONFIDENCE_LABEL, last.confidence)}
              </Pill>
              <span>
                {formatDate(last.createdAt)}
                {last.authorName && ` · ${last.authorName}`}
              </span>
              {last.note && (
                <span className="min-w-0 max-w-full truncate text-ink-soft sm:max-w-[420px]" title={last.note}>
                  „{last.note}”
                </span>
              )}
            </>
          ) : (
            <span>bez check-inu</span>
          )}
        </div>
        {!closed && (
          <span className="flex gap-3 text-[12px]">
            <button onClick={onCheckIn} className="font-semibold text-accent hover:underline">
              check-in
            </button>
            <button onClick={onEdit} className="text-muted hover:text-accent">
              edytuj
            </button>
            <button onClick={onDelete} className="text-muted hover:text-crit">
              usuń
            </button>
          </span>
        )}
      </div>

      {kr.checkIns.length > 1 && (
        <details className="mt-2">
          <summary className="cursor-pointer text-[11.5px] text-muted hover:text-accent">
            historia check-inów ({kr.checkIns.length})
          </summary>
          <ul className="mt-2 space-y-1 border-l-2 border-border pl-3">
            {kr.checkIns.map((c) => (
              <li key={c.id} className="text-[12px] text-ink-soft">
                <span className="font-mono text-[11px] text-muted">{formatDate(c.createdAt)}</span>{" "}
                <span className="font-semibold text-ink">{formatMetric(c.value, kr.unit)}</span> ·{" "}
                {labelOf(CHECKIN_CONFIDENCE_LABEL, c.confidence)}
                {c.authorName && <span className="text-muted"> · {c.authorName}</span>}
                {c.note && <span className="block text-muted">„{c.note}”</span>}
              </li>
            ))}
          </ul>
        </details>
      )}
    </li>
  );
}

function ObjectiveCard({
  objective,
  onDialog,
  onAction,
}: {
  objective: ObjectiveView;
  onDialog: (d: DialogState) => void;
  onAction: (fn: () => Promise<Response>, fallback: string) => void;
}) {
  const closed = objective.status === "CLOSED";
  const tone = statusTone(objective.tone);

  function setStatus(status: "ACTIVE" | "CLOSED") {
    if (status === "CLOSED" && !window.confirm("Zamknąć cel? Wyniki liczone z danych zostaną zamrożone.")) return;
    onAction(
      () =>
        fetch(`/api/okr/${objective.id}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ status }),
        }),
      "Nie udało się zmienić statusu celu.",
    );
  }

  function remove() {
    if (!window.confirm(`Usunąć cel „${objective.title}” razem z rezultatami i check-inami?`)) return;
    onAction(() => fetch(`/api/okr/${objective.id}`, { method: "DELETE" }), "Nie udało się usunąć celu.");
  }

  function removeKr(kr: KeyResultView) {
    if (!window.confirm(`Usunąć rezultat „${kr.title}”?`)) return;
    onAction(() => fetch(`/api/okr/key-results/${kr.id}`, { method: "DELETE" }), "Nie udało się usunąć rezultatu.");
  }

  return (
    // min-w-0: element siatki nie moze rozpychac sie do szerokosci najdluzszej linii
    // (na telefonie komentarz z check-inu wypychal karte poza ekran).
    <article className="min-w-0 rounded-2xl border border-border bg-surface shadow-card">
      <div className="border-b border-border px-5 py-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0 flex-1">
            <p className="font-mono text-[10.5px] uppercase tracking-wider text-muted">
              {objective.rangeLabel}
              {objective.ownerName && ` · ${objective.ownerName}`}
            </p>
            <h3 className="mt-1 font-display text-[17px] font-bold leading-snug text-ink">{objective.title}</h3>
            {objective.description && <p className="mt-1 text-[13px] text-ink-soft">{objective.description}</p>}
          </div>
          <div className="text-right">
            <p className="font-display text-[26px] font-black leading-none tabular-nums text-ink">
              {formatPct(objective.progress)}
            </p>
            <div className="mt-1.5">
              <Pill tone={tone} dot={tone !== "neutral"}>
                {objective.statusLabel}
              </Pill>
            </div>
          </div>
        </div>

        <div className="mt-3">
          <ProgressBar progress={objective.progress} expected={closed ? undefined : objective.expected} tone={tone} />
          {!closed && objective.expected > 0 && objective.expected < 1 && (
            <p className="mt-1.5 text-[11.5px] text-muted">
              Kreska na pasku: upłynęło {Math.round(objective.expected * 100)}% okresu — tyle postępu oznacza plan.
            </p>
          )}
        </div>

        <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-[12.5px]">
          {!closed && (
            <button
              onClick={() => onDialog({ kind: "keyResult", objective })}
              className="font-semibold text-accent hover:underline"
            >
              + kluczowy rezultat
            </button>
          )}
          {!closed && (
            <button onClick={() => onDialog({ kind: "objective", objective })} className="text-muted hover:text-accent">
              edytuj cel
            </button>
          )}
          <button onClick={() => setStatus(closed ? "ACTIVE" : "CLOSED")} className="text-muted hover:text-accent">
            {closed ? "otwórz ponownie" : "zamknij cel"}
          </button>
          <button onClick={remove} className="text-muted hover:text-crit">
            usuń
          </button>
        </div>
      </div>

      {objective.keyResults.length === 0 ? (
        <p className="px-5 py-4 text-[13px] text-muted">
          Brak kluczowych rezultatów. Cel bez mierzalnych rezultatów to tylko hasło — dodaj 2–4.
        </p>
      ) : (
        <ul className="divide-y divide-border">
          {objective.keyResults.map((kr) => (
            <KeyResultRow
              key={kr.id}
              kr={kr}
              closed={closed}
              onCheckIn={() => onDialog({ kind: "checkIn", keyResult: kr })}
              onEdit={() => onDialog({ kind: "keyResult", objective, keyResult: kr })}
              onDelete={() => removeKr(kr)}
            />
          ))}
        </ul>
      )}
    </article>
  );
}

export function OkrBoard({
  objectives,
  owners,
}: {
  objectives: ObjectiveView[];
  owners: { id: string; fullName: string }[];
}) {
  const router = useRouter();
  const [dialog, setDialog] = useState<DialogState>(null);
  const [error, setError] = useState<string | null>(null);

  const active = objectives.filter((o) => o.status !== "CLOSED");
  const closed = objectives.filter((o) => o.status === "CLOSED");

  async function runAction(fn: () => Promise<Response>, fallback: string) {
    setError(null);
    const res = await fn();
    if (!res.ok) {
      setError(await readError(res, fallback));
      return;
    }
    router.refresh();
  }

  const done = () => {
    setDialog(null);
    router.refresh();
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="max-w-[720px] text-[13px] text-muted">
          Cel mówi, dokąd zmierzamy; kluczowe rezultaty — po czym poznamy, że dotarliśmy. Rezultaty „z danych” liczą się
          same z CRM i projektów, ręczne aktualizujesz check-inem.
        </p>
        <button
          onClick={() => setDialog({ kind: "objective" })}
          className="rounded-lg bg-accent-deep px-4 py-2 text-[13.5px] font-bold text-on-accent hover:opacity-90"
        >
          Nowy cel
        </button>
      </div>

      {error && (
        <p className="rounded-lg border border-crit bg-crit-soft px-3 py-2 text-[13px] text-crit">{error}</p>
      )}

      {active.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-border px-6 py-10 text-center">
          <p className="font-display text-[16px] font-bold text-ink">Brak celów w toku</p>
          <p className="mx-auto mt-1 max-w-[520px] text-[13px] text-muted">
            Zacznij od jednego celu na kwartał, np. „Polecenia jako główny kanał pozyskania”, z rezultatami: liczba
            leadów z poleceń, skuteczność ofert z poleceń, NPS.
          </p>
        </div>
      ) : (
        <div className="grid gap-5 xl:grid-cols-2">
          {active.map((o) => (
            <ObjectiveCard key={o.id} objective={o} onDialog={setDialog} onAction={runAction} />
          ))}
        </div>
      )}

      {closed.length > 0 && (
        <details className="rounded-2xl border border-border bg-surface px-5 py-3">
          <summary className="cursor-pointer text-[13.5px] font-semibold text-ink">
            Zamknięte cele ({closed.length})
          </summary>
          <div className="mt-4 grid gap-5 pb-2 xl:grid-cols-2">
            {closed.map((o) => (
              <ObjectiveCard key={o.id} objective={o} onDialog={setDialog} onAction={runAction} />
            ))}
          </div>
        </details>
      )}

      {dialog?.kind === "objective" && (
        <ObjectiveDialog initial={dialog.objective} owners={owners} onClose={() => setDialog(null)} onSaved={done} />
      )}
      {dialog?.kind === "keyResult" && (
        <KeyResultDialog
          objective={dialog.objective}
          initial={dialog.keyResult}
          owners={owners}
          onClose={() => setDialog(null)}
          onSaved={done}
        />
      )}
      {dialog?.kind === "checkIn" && (
        <CheckInDialog keyResult={dialog.keyResult} onClose={() => setDialog(null)} onSaved={done} />
      )}
    </div>
  );
}
