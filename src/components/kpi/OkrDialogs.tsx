"use client";

import { useState } from "react";
import { Dialog, dialogField, dialogLabel, readError } from "@/components/crm/Dialog";
import { DateField } from "@/components/ui/DateField";
import {
  CHECKIN_CONFIDENCE,
  CHECKIN_CONFIDENCE_LABEL,
  KEY_RESULT_KINDS,
  KEY_RESULT_KIND_LABEL,
  KPI_CATEGORIES,
  KPI_CATEGORY_LABEL,
  KPI_UNIT_LABEL,
  LEAD_SOURCES,
  LEAD_SOURCE_LABEL,
  MANUAL_KPI_UNITS,
  SERVICE_TYPES,
  SERVICE_TYPE_LABEL,
} from "@/lib/domain";
import { METRICS, METRIC_KEYS, formatMetric, isMetricKey, quarterBounds, yearBounds } from "@/lib/kpi";
import type { KeyResultView, ObjectiveView } from "@/server/services/kpi";

function toDateInput(value: Date | string | null | undefined): string {
  if (!value) return "";
  const d = new Date(value);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function Actions({ pending, label, onClose }: { pending: boolean; label: string; onClose: () => void }) {
  return (
    <div className="flex gap-3 pt-1">
      <button
        type="submit"
        disabled={pending}
        className="rounded-lg bg-accent-deep px-5 py-2.5 text-[14px] font-bold text-white hover:opacity-90 disabled:opacity-50"
      >
        {pending ? "Zapisywanie…" : label}
      </button>
      <button
        type="button"
        onClick={onClose}
        className="rounded-lg border border-border px-5 py-2.5 text-[14px] font-semibold text-ink-soft hover:bg-surface-2"
      >
        Anuluj
      </button>
    </div>
  );
}

function ErrorBox({ error }: { error: string | null }) {
  if (!error) return null;
  return <p className="rounded-lg border border-crit bg-crit-soft px-3 py-2 text-[13px] text-crit">{error}</p>;
}

// ═══════════════════════════════════════════════════════════════════════════
//  CEL
// ═══════════════════════════════════════════════════════════════════════════

export function ObjectiveDialog({
  initial,
  owners,
  onClose,
  onSaved,
}: {
  initial?: ObjectiveView;
  owners: { id: string; fullName: string }[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const editing = !!initial;
  const current = quarterBounds(0);
  const [title, setTitle] = useState(initial?.title ?? "");
  const [description, setDescription] = useState(initial?.description ?? "");
  const [start, setStart] = useState(toDateInput(initial?.periodStart ?? current.start));
  const [end, setEnd] = useState(toDateInput(initial?.periodEnd ?? current.end));
  const [ownerId, setOwnerId] = useState(initial?.ownerId ?? "");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  const presets = [quarterBounds(0), quarterBounds(1), yearBounds(0), yearBounds(1)];

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setPending(true);
    setError(null);
    const body = {
      title: title.trim(),
      description: description.trim() || null,
      periodStart: start,
      periodEnd: end,
      ownerId: ownerId || null,
    };
    const res = await fetch(editing ? `/api/okr/${initial.id}` : "/api/okr", {
      method: editing ? "PATCH" : "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    if (!res.ok) {
      setError(await readError(res, "Nie udało się zapisać celu."));
      setPending(false);
      return;
    }
    onSaved();
  }

  return (
    <Dialog title={editing ? "Edycja celu" : "Nowy cel"} onClose={onClose}>
      <form onSubmit={submit} className="mt-5 space-y-4">
        <label className="block">
          <span className={dialogLabel}>Cel — jakościowo, dokąd zmierzamy</span>
          <input
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            required
            minLength={3}
            placeholder="Np. Polecenia jako główny kanał pozyskania"
            className={dialogField}
          />
        </label>

        <label className="block">
          <span className={dialogLabel}>Dlaczego to ważne (opcjonalnie)</span>
          <textarea
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            rows={2}
            className={dialogField}
          />
        </label>

        <div>
          <span className={dialogLabel}>Okres</span>
          <div className="mt-1.5 flex flex-wrap gap-1.5">
            {presets.map((p) => {
              const active = toDateInput(p.start) === start && toDateInput(p.end) === end;
              return (
                <button
                  key={p.label}
                  type="button"
                  onClick={() => {
                    setStart(toDateInput(p.start));
                    setEnd(toDateInput(p.end));
                  }}
                  className={`rounded-full border px-3 py-1 text-[12px] font-semibold ${
                    active ? "border-accent bg-accent-soft text-accent" : "border-border text-ink-soft hover:bg-surface-2"
                  }`}
                >
                  {p.label}
                </button>
              );
            })}
          </div>
          <div className="mt-3 grid gap-4 sm:grid-cols-2">
            <label className="block">
              <span className={dialogLabel}>Od</span>
              <DateField value={start} onChange={(e) => setStart(e.target.value)} required className={dialogField} />
            </label>
            <label className="block">
              <span className={dialogLabel}>Do (włącznie)</span>
              <DateField value={end} onChange={(e) => setEnd(e.target.value)} required className={dialogField} />
            </label>
          </div>
        </div>

        <label className="block">
          <span className={dialogLabel}>Właściciel celu</span>
          <select value={ownerId} onChange={(e) => setOwnerId(e.target.value)} className={dialogField}>
            <option value="">{editing ? "bez właściciela" : "ja"}</option>
            {owners.map((o) => (
              <option key={o.id} value={o.id}>
                {o.fullName}
              </option>
            ))}
          </select>
        </label>

        <ErrorBox error={error} />
        <Actions pending={pending} label={editing ? "Zapisz" : "Utwórz cel"} onClose={onClose} />
      </form>
    </Dialog>
  );
}

// ═══════════════════════════════════════════════════════════════════════════
//  KLUCZOWY REZULTAT
// ═══════════════════════════════════════════════════════════════════════════

export function KeyResultDialog({
  objective,
  initial,
  owners,
  onClose,
  onSaved,
}: {
  objective: ObjectiveView;
  initial?: KeyResultView;
  owners: { id: string; fullName: string }[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const editing = !!initial;
  const [title, setTitle] = useState(initial?.title ?? "");
  const [kind, setKind] = useState<string>(initial?.kind ?? "METRIC");
  const [metric, setMetric] = useState<string>(initial?.metric ?? "LEADS_NEW");
  const [unit, setUnit] = useState<string>(initial && initial.kind === "MANUAL" ? initial.unit : "COUNT");
  const [startValue, setStartValue] = useState(String(initial?.startValue ?? 0));
  const [targetValue, setTargetValue] = useState(initial ? String(initial.targetValue) : "");
  const [weight, setWeight] = useState(String(initial?.weight ?? 1));
  const [filterSource, setFilterSource] = useState(initial?.filterSource ?? "");
  const [filterServiceType, setFilterServiceType] = useState(initial?.filterServiceType ?? "");
  const [filterOwnerId, setFilterOwnerId] = useState(initial?.filterOwnerId ?? "");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  const catalog = kind === "METRIC" && isMetricKey(metric) ? METRICS[metric] : null;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setPending(true);
    setError(null);
    const body = {
      title: title.trim(),
      kind,
      metric: kind === "METRIC" ? metric : null,
      unit: kind === "MANUAL" ? unit : "COUNT",
      startValue,
      targetValue,
      weight: Number(weight.replace(",", ".")),
      filterSource: catalog?.filterable ? filterSource || null : null,
      filterServiceType: catalog?.filterable ? filterServiceType || null : null,
      filterOwnerId: catalog?.filterable ? filterOwnerId || null : null,
    };
    const res = await fetch(editing ? `/api/okr/key-results/${initial.id}` : `/api/okr/${objective.id}/key-results`, {
      method: editing ? "PATCH" : "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    if (!res.ok) {
      setError(await readError(res, "Nie udało się zapisać rezultatu."));
      setPending(false);
      return;
    }
    onSaved();
  }

  return (
    <Dialog title={editing ? "Edycja kluczowego rezultatu" : "Nowy kluczowy rezultat"} onClose={onClose}>
      <p className="mt-1 text-[12.5px] text-muted">
        Cel: <span className="text-ink-soft">{objective.title}</span> · {objective.rangeLabel}
      </p>
      <form onSubmit={submit} className="mt-4 space-y-4">
        <label className="block">
          <span className={dialogLabel}>Rezultat — mierzalnie</span>
          <input
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            required
            minLength={3}
            placeholder="Np. 12 leadów z poleceń w kwartale"
            className={dialogField}
          />
        </label>

        <div>
          <span className={dialogLabel}>Jak mierzymy</span>
          <div className="mt-1.5 grid gap-2 sm:grid-cols-2">
            {KEY_RESULT_KINDS.map((k) => (
              <label
                key={k}
                className={`flex cursor-pointer items-start gap-2 rounded-lg border px-3 py-2 text-[13px] ${
                  kind === k ? "border-accent bg-accent-soft text-ink" : "border-border text-ink-soft"
                }`}
              >
                <input type="radio" name="kind" checked={kind === k} onChange={() => setKind(k)} className="mt-0.5" />
                {KEY_RESULT_KIND_LABEL[k]}
              </label>
            ))}
          </div>
        </div>

        {kind === "METRIC" ? (
          <>
            <label className="block">
              <span className={dialogLabel}>Wskaźnik</span>
              <select value={metric} onChange={(e) => setMetric(e.target.value)} className={dialogField}>
                {KPI_CATEGORIES.map((cat) => (
                  <optgroup key={cat} label={KPI_CATEGORY_LABEL[cat]}>
                    {METRIC_KEYS.filter((k) => METRICS[k].category === cat).map((k) => (
                      <option key={k} value={k}>
                        {METRICS[k].label}
                      </option>
                    ))}
                  </optgroup>
                ))}
              </select>
            </label>
            {catalog && (
              <p className="rounded-lg bg-surface-2 px-3 py-2.5 text-[12.5px] leading-relaxed text-ink-soft">
                {catalog.description}{" "}
                <span className="text-muted">
                  {catalog.periodic
                    ? `Liczone w okresie celu (${objective.rangeLabel}).`
                    : "To stan na dziś — rezultat pokaże wartość z chwili oglądania, a po zamknięciu celu zostanie zamrożony."}
                </span>
              </p>
            )}
            {catalog?.filterable && (
              <div className="grid gap-3 sm:grid-cols-3">
                <label className="block">
                  <span className={dialogLabel}>Kanał</span>
                  <select value={filterSource} onChange={(e) => setFilterSource(e.target.value)} className={dialogField}>
                    <option value="">wszystkie</option>
                    {LEAD_SOURCES.map((s) => (
                      <option key={s} value={s}>
                        {LEAD_SOURCE_LABEL[s]}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="block">
                  <span className={dialogLabel}>Usługa</span>
                  <select
                    value={filterServiceType}
                    onChange={(e) => setFilterServiceType(e.target.value)}
                    className={dialogField}
                  >
                    <option value="">wszystkie</option>
                    {SERVICE_TYPES.map((s) => (
                      <option key={s} value={s}>
                        {SERVICE_TYPE_LABEL[s]}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="block">
                  <span className={dialogLabel}>Opiekun</span>
                  <select value={filterOwnerId} onChange={(e) => setFilterOwnerId(e.target.value)} className={dialogField}>
                    <option value="">wszyscy</option>
                    {owners.map((o) => (
                      <option key={o.id} value={o.id}>
                        {o.fullName}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
            )}
          </>
        ) : (
          <label className="block">
            <span className={dialogLabel}>Jednostka</span>
            <select value={unit} onChange={(e) => setUnit(e.target.value)} className={dialogField}>
              {MANUAL_KPI_UNITS.map((u) => (
                <option key={u} value={u}>
                  {KPI_UNIT_LABEL[u]}
                </option>
              ))}
            </select>
          </label>
        )}

        <div className="grid gap-4 sm:grid-cols-3">
          <label className="block">
            <span className={dialogLabel}>Wartość startowa</span>
            <input
              value={startValue}
              onChange={(e) => setStartValue(e.target.value)}
              inputMode="decimal"
              required
              className={dialogField}
            />
          </label>
          <label className="block">
            <span className={dialogLabel}>Wartość docelowa</span>
            <input
              value={targetValue}
              onChange={(e) => setTargetValue(e.target.value)}
              inputMode="decimal"
              required
              className={dialogField}
            />
          </label>
          <label className="block">
            <span className={dialogLabel}>Waga</span>
            <input
              value={weight}
              onChange={(e) => setWeight(e.target.value)}
              inputMode="decimal"
              className={dialogField}
            />
          </label>
        </div>
        <p className="-mt-2 text-[12px] text-muted">
          Cel malejący (np. cykl z 60 do 40 dni) ustawiasz, wpisując docelową mniejszą od startowej. Waga decyduje,
          ile rezultat znaczy w postępie celu — domyślnie wszystkie po równo.
        </p>

        <ErrorBox error={error} />
        <Actions pending={pending} label={editing ? "Zapisz" : "Dodaj rezultat"} onClose={onClose} />
      </form>
    </Dialog>
  );
}

// ═══════════════════════════════════════════════════════════════════════════
//  CHECK-IN
// ═══════════════════════════════════════════════════════════════════════════

export function CheckInDialog({
  keyResult,
  onClose,
  onSaved,
}: {
  keyResult: KeyResultView;
  onClose: () => void;
  onSaved: () => void;
}) {
  const manual = keyResult.kind !== "METRIC";
  const [value, setValue] = useState(keyResult.value === null ? "" : String(keyResult.value));
  const [confidence, setConfidence] = useState<string>(keyResult.checkIns[0]?.confidence ?? "ON_TRACK");
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setPending(true);
    setError(null);
    const res = await fetch(`/api/okr/key-results/${keyResult.id}/check-ins`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ value: manual ? value : null, confidence, note: note.trim() || null }),
    });
    if (!res.ok) {
      setError(await readError(res, "Nie udało się zapisać check-inu."));
      setPending(false);
      return;
    }
    onSaved();
  }

  const toneClass: Record<string, string> = {
    ON_TRACK: "border-good bg-good-soft text-good",
    AT_RISK: "border-warn bg-warn-soft text-warn",
    OFF_TRACK: "border-crit bg-crit-soft text-crit",
  };

  return (
    <Dialog title="Check-in rezultatu" onClose={onClose}>
      <p className="mt-1 text-[13px] text-ink-soft">{keyResult.title}</p>
      <form onSubmit={submit} className="mt-4 space-y-4">
        {manual ? (
          <label className="block">
            <span className={dialogLabel}>
              Bieżąca wartość (start {formatMetric(keyResult.startValue, keyResult.unit)}, cel{" "}
              {formatMetric(keyResult.targetValue, keyResult.unit)})
            </span>
            <input
              value={value}
              onChange={(e) => setValue(e.target.value)}
              inputMode="decimal"
              required
              autoFocus
              className={dialogField}
            />
          </label>
        ) : (
          <p className="rounded-lg bg-surface-2 px-3 py-2.5 text-[13px] text-ink-soft">
            Wartość liczy się z danych:{" "}
            <span className="font-semibold text-ink">{formatMetric(keyResult.value, keyResult.unit)}</span>. Check-in
            zapisze ją w historii razem z Twoją oceną.
          </p>
        )}

        <div>
          <span className={dialogLabel}>Jak oceniasz szanse na cel</span>
          <div className="mt-1.5 grid gap-2 sm:grid-cols-3">
            {CHECKIN_CONFIDENCE.map((c) => (
              <label
                key={c}
                className={`flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-2 text-[13px] font-semibold ${
                  confidence === c ? toneClass[c] : "border-border text-ink-soft"
                }`}
              >
                <input type="radio" name="confidence" checked={confidence === c} onChange={() => setConfidence(c)} />
                {CHECKIN_CONFIDENCE_LABEL[c]}
              </label>
            ))}
          </div>
        </div>

        <label className="block">
          <span className={dialogLabel}>Komentarz — co się zmieniło, co blokuje</span>
          <textarea value={note} onChange={(e) => setNote(e.target.value)} rows={3} className={dialogField} />
        </label>

        <ErrorBox error={error} />
        <Actions pending={pending} label="Zapisz check-in" onClose={onClose} />
      </form>
    </Dialog>
  );
}
