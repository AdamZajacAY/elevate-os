"use client";

import { useState } from "react";
import { Dialog, dialogField, dialogLabel, readError } from "@/components/crm/Dialog";
import {
  KPI_AGGREGATIONS,
  KPI_AGGREGATION_LABEL,
  KPI_CATEGORIES,
  KPI_CATEGORY_LABEL,
  KPI_DIRECTIONS,
  KPI_DIRECTION_LABEL,
  KPI_PERIODS,
  KPI_PERIOD_LABEL,
  KPI_UNIT_LABEL,
  LEAD_SOURCES,
  LEAD_SOURCE_LABEL,
  MANUAL_KPI_UNITS,
  SERVICE_TYPES,
  SERVICE_TYPE_LABEL,
  type KpiUnit,
} from "@/lib/domain";
import { MANUAL_METRIC, METRICS, METRIC_KEYS, isMetricKey, type KpiSuggestion } from "@/lib/kpi";
import type { KpiView } from "@/server/services/kpi";
import { plural } from "@/components/kpi/parts";

const UNIT_SUFFIX: Record<string, string> = {
  PERCENT: "%",
  MONEY: "PLN",
  MONEY_PER_DAY: "PLN/dzień",
  DAYS: "dni",
  MONTHS: "mies.",
  HOURS: "h",
};

/** Formularz wskaznika — nowy, edycja albo start z sugestii. */
export function KpiDialog({
  initial,
  preset,
  owners,
  onClose,
  onSaved,
}: {
  initial?: KpiView;
  preset?: KpiSuggestion;
  owners: { id: string; fullName: string }[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const editing = !!initial;
  const startMetric = initial?.metric ?? preset?.metric ?? "LEADS_NEW";
  const catalogOf = (m: string) => (isMetricKey(m) ? METRICS[m] : null);

  const [metric, setMetric] = useState<string>(startMetric);
  const [name, setName] = useState(
    initial?.name ?? preset?.name ?? catalogOf(startMetric)?.label ?? "",
  );
  const [nameTouched, setNameTouched] = useState(editing || !!preset);
  const [category, setCategory] = useState<string>(
    initial?.category ?? preset?.category ?? catalogOf(startMetric)?.category ?? "SPRZEDAZ",
  );
  const [period, setPeriod] = useState<string>(initial?.period ?? preset?.period ?? "MONTH");
  const [target, setTarget] = useState(initial?.target !== null && initial?.target !== undefined ? String(initial.target) : "");
  const [direction, setDirection] = useState<string>(
    initial?.direction ?? preset?.direction ?? catalogOf(startMetric)?.direction ?? "UP",
  );
  const [warnThreshold, setWarnThreshold] = useState(initial?.warnThreshold ?? 80);
  const [filterSource, setFilterSource] = useState(initial?.filterSource ?? preset?.filterSource ?? "");
  const [filterServiceType, setFilterServiceType] = useState(initial?.filterServiceType ?? "");
  const [filterOwnerId, setFilterOwnerId] = useState(initial?.filterOwnerId ?? "");
  const [unit, setUnit] = useState<string>(
    (initial && !isMetricKey(initial.metric) ? initial.unit : null) ?? preset?.unit ?? "COUNT",
  );
  const [aggregation, setAggregation] = useState<string>(initial?.aggregation ?? preset?.aggregation ?? "SUM");
  const [description, setDescription] = useState(initial?.description ?? preset?.description ?? "");
  const [isVisible, setIsVisible] = useState(initial?.isVisible ?? true);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  const catalog = catalogOf(metric);
  const manual = metric === MANUAL_METRIC;
  const effectiveUnit = (catalog?.unit ?? unit) as KpiUnit;
  const suffix = UNIT_SUFFIX[effectiveUnit];

  function changeMetric(next: string) {
    setMetric(next);
    const m = catalogOf(next);
    if (m) {
      if (!nameTouched) setName(m.label);
      setCategory(m.category);
      setDirection(m.direction);
      if (!m.filterable) {
        setFilterSource("");
        setFilterServiceType("");
        setFilterOwnerId("");
      }
    } else if (!nameTouched) {
      setName("");
    }
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setPending(true);
    setError(null);

    const body = {
      name: name.trim(),
      description: description.trim() || null,
      metric,
      category,
      period,
      target: target.trim() === "" ? null : target.trim(),
      direction,
      warnThreshold: Number(warnThreshold),
      filterSource: filterSource || null,
      filterServiceType: filterServiceType || null,
      filterOwnerId: filterOwnerId || null,
      unit: manual ? unit : null,
      aggregation: manual ? aggregation : null,
      isVisible,
    };

    const res = await fetch(editing ? `/api/kpi/${initial.id}` : "/api/kpi", {
      method: editing ? "PATCH" : "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    if (!res.ok) {
      setError(await readError(res, "Nie udało się zapisać wskaźnika."));
      setPending(false);
      return;
    }
    onSaved();
  }

  async function remove() {
    if (!initial) return;
    const n = initial.entries.length;
    const extra =
      n > 0 ? ` Razem z nim ${plural(n, "zniknie 1 wpis", `znikną ${n} wpisy`, `zniknie ${n} wpisów`)}.` : "";
    if (!window.confirm(`Usunąć wskaźnik „${initial.name}”?${extra} Dane źródłowe zostają.`)) return;
    setPending(true);
    const res = await fetch(`/api/kpi/${initial.id}`, { method: "DELETE" });
    if (!res.ok) {
      setError(await readError(res, "Nie udało się usunąć wskaźnika."));
      setPending(false);
      return;
    }
    onSaved();
  }

  return (
    <Dialog title={editing ? "Ustawienia wskaźnika" : "Nowy wskaźnik"} onClose={onClose}>
      <form onSubmit={submit} className="mt-5 space-y-4">
        <label className="block">
          <span className={dialogLabel}>Co mierzymy</span>
          <select value={metric} onChange={(e) => changeMetric(e.target.value)} className={dialogField}>
            {KPI_CATEGORIES.map((cat) => (
              <optgroup key={cat} label={KPI_CATEGORY_LABEL[cat]}>
                {METRIC_KEYS.filter((k) => METRICS[k].category === cat).map((k) => (
                  <option key={k} value={k}>
                    {METRICS[k].label}
                  </option>
                ))}
              </optgroup>
            ))}
            <optgroup label="Własne">
              <option value={MANUAL_METRIC}>Wskaźnik ręczny — wpisuję wartości</option>
            </optgroup>
          </select>
        </label>

        <p className="rounded-lg bg-surface-2 px-3 py-2.5 text-[12.5px] leading-relaxed text-ink-soft">
          {catalog
            ? catalog.description
            : "Dla rzeczy, których system nie wie sam — NPS, koszt marketingu, liczba publikacji. Wartości dodajesz wpisami z datą."}
        </p>

        <div className="grid gap-4 sm:grid-cols-2">
          <label className="block sm:col-span-2">
            <span className={dialogLabel}>Nazwa na pulpicie</span>
            <input
              value={name}
              onChange={(e) => {
                setName(e.target.value);
                setNameTouched(true);
              }}
              required
              minLength={2}
              maxLength={120}
              className={dialogField}
            />
          </label>

          <label className="block">
            <span className={dialogLabel}>Sekcja pulpitu</span>
            <select value={category} onChange={(e) => setCategory(e.target.value)} className={dialogField}>
              {KPI_CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {KPI_CATEGORY_LABEL[c]}
                </option>
              ))}
            </select>
          </label>

          {catalog && !catalog.periodic ? (
            <div className="block">
              <span className={dialogLabel}>Okres</span>
              <p className="mt-1.5 rounded-lg border border-dashed border-border px-3 py-2 text-[13px] text-muted">
                stan na dziś — okres nie ma znaczenia
              </p>
            </div>
          ) : (
            <label className="block">
              <span className={dialogLabel}>Okres</span>
              <select value={period} onChange={(e) => setPeriod(e.target.value)} className={dialogField}>
                {KPI_PERIODS.map((p) => (
                  <option key={p} value={p}>
                    {KPI_PERIOD_LABEL[p]}
                  </option>
                ))}
              </select>
            </label>
          )}

          {manual && (
            <>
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
              <label className="block">
                <span className={dialogLabel}>Wpisy z okresu</span>
                <select
                  value={aggregation}
                  onChange={(e) => setAggregation(e.target.value)}
                  className={dialogField}
                >
                  {KPI_AGGREGATIONS.map((a) => (
                    <option key={a} value={a}>
                      {KPI_AGGREGATION_LABEL[a]}
                    </option>
                  ))}
                </select>
              </label>
            </>
          )}

          <label className="block">
            <span className={dialogLabel}>Cel{suffix ? ` (${suffix})` : ""}</span>
            <input
              value={target}
              onChange={(e) => setTarget(e.target.value)}
              inputMode="decimal"
              placeholder="bez celu"
              className={dialogField}
            />
          </label>

          <label className="block">
            <span className={dialogLabel}>Kierunek</span>
            <select value={direction} onChange={(e) => setDirection(e.target.value)} className={dialogField}>
              {KPI_DIRECTIONS.map((d) => (
                <option key={d} value={d}>
                  {KPI_DIRECTION_LABEL[d]}
                </option>
              ))}
            </select>
          </label>

          <label className="block sm:col-span-2">
            <span className={dialogLabel}>Próg ostrzeżenia</span>
            <div className="mt-1.5 flex items-center gap-3">
              <input
                type="number"
                min={1}
                max={99}
                value={warnThreshold}
                onChange={(e) => setWarnThreshold(Number(e.target.value))}
                className={`${dialogField} mt-0 w-24`}
              />
              <span className="text-[12.5px] text-muted">
                {direction === "DOWN"
                  ? `żółty do ${200 - warnThreshold}% limitu, powyżej czerwony`
                  : `żółty od ${warnThreshold}% celu, poniżej czerwony`}
              </span>
            </div>
          </label>
        </div>

        {catalog?.filterable && (
          <fieldset className="rounded-xl border border-border p-4">
            <legend className={`${dialogLabel} px-1`}>Zawęź do szans</legend>
            <div className="grid gap-4 sm:grid-cols-3">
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
          </fieldset>
        )}

        <label className="block">
          <span className={dialogLabel}>Notatka (opcjonalnie)</span>
          <textarea
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            rows={2}
            placeholder="Np. skąd wziął się cel albo kto odpowiada za wynik"
            className={dialogField}
          />
        </label>

        <label className="flex items-center gap-2 text-[13.5px] text-ink">
          <input type="checkbox" checked={isVisible} onChange={(e) => setIsVisible(e.target.checked)} />
          Pokazuj na pulpicie
        </label>

        {error && (
          <p className="rounded-lg border border-crit bg-crit-soft px-3 py-2 text-[13px] text-crit">{error}</p>
        )}

        <div className="flex flex-wrap items-center gap-3 pt-1">
          <button
            type="submit"
            disabled={pending}
            className="rounded-lg bg-accent-deep px-5 py-2.5 text-[14px] font-bold text-on-accent hover:opacity-90 disabled:opacity-50"
          >
            {pending ? "Zapisywanie…" : editing ? "Zapisz" : "Dodaj wskaźnik"}
          </button>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-border px-5 py-2.5 text-[14px] font-semibold text-ink-soft hover:bg-surface-2"
          >
            Anuluj
          </button>
          {editing && (
            <button
              type="button"
              onClick={remove}
              disabled={pending}
              className="ml-auto text-[13px] font-semibold text-crit hover:underline disabled:opacity-50"
            >
              Usuń wskaźnik
            </button>
          )}
        </div>
      </form>
    </Dialog>
  );
}
