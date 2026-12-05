"use client";

import { dialogField, dialogLabel } from "@/components/crm/Dialog";
import { DateField } from "@/components/ui/DateField";
import {
  MAX_AHEAD,
  MAX_COUNT,
  MAX_INTERVAL,
  describeRecurrence,
  isoWeekday,
  type RecurrenceFrequency,
  type RecurrenceRule,
} from "@/lib/recurrence";
import { isScheduledKind } from "@/lib/tasks";
import type { TimingValue } from "@/components/tasks/TaskTimingFields";

/**
 * "Powtarzaj" w formularzu nowego zadania, spotkania albo callu.
 *
 * Gotowe wybory pokrywaja typowe przypadki (cotygodniowy call, raport w dni robocze,
 * comiesieczny przeglad), "Niestandardowo" daje odstep, dni tygodnia i koniec serii.
 * Regula liczy sie od dnia pierwszego wystapienia — dlatego bez daty pole jest wylaczone.
 */

type Preset = "NONE" | "DAILY" | "WORKDAYS" | "WEEKLY" | "BIWEEKLY" | "MONTHLY" | "CUSTOM";
type EndMode = "NEVER" | "UNTIL" | "COUNT";

export type RecurrenceState = {
  preset: Preset;
  frequency: RecurrenceFrequency;
  interval: string;
  weekdays: number[];
  end: EndMode;
  until: string;
  count: string;
};

export const NO_RECURRENCE: RecurrenceState = {
  preset: "NONE",
  frequency: "WEEKLY",
  interval: "1",
  weekdays: [],
  end: "NEVER",
  until: "",
  count: "10",
};

const WEEKDAYS: { value: number; short: string; long: string }[] = [
  { value: 1, short: "pn", long: "poniedziałek" },
  { value: 2, short: "wt", long: "wtorek" },
  { value: 3, short: "śr", long: "środa" },
  { value: 4, short: "czw", long: "czwartek" },
  { value: 5, short: "pt", long: "piątek" },
  { value: 6, short: "sob", long: "sobota" },
  { value: 7, short: "nd", long: "niedziela" },
];

/** W ktory dzien "w" — "w poniedziałek", "we wtorek", "w środę". */
const ON_WEEKDAY = ["", "w poniedziałek", "we wtorek", "w środę", "w czwartek", "w piątek", "w sobotę", "w niedzielę"];

const HORIZON_TEXT: Record<RecurrenceFrequency, string> = {
  DAILY: "tydzień",
  WEEKLY: "5 tygodni",
  MONTHLY: "2 miesiące",
};

/** Dzien pierwszego wystapienia z pol terminu — ten sam, od ktorego serwer liczy regule. */
export function anchorDayOf(kind: string, timing: TimingValue): string | null {
  if (isScheduledKind(kind)) {
    return (timing.hasTime ? timing.startDate : timing.endDate || timing.startDate) || null;
  }
  return timing.endDate || null;
}

/** Stan formularza → regula. `null` = bez powtarzania. */
function ruleOf(state: RecurrenceState): RecurrenceRule | null {
  const end = {
    until: state.end === "UNTIL" && state.until ? state.until : null,
    count: state.end === "COUNT" ? Number(state.count) || null : null,
  };
  switch (state.preset) {
    case "NONE":
      return null;
    case "DAILY":
      return { frequency: "DAILY", interval: 1, weekdays: null, ...end };
    case "WORKDAYS":
      return { frequency: "WEEKLY", interval: 1, weekdays: [1, 2, 3, 4, 5], ...end };
    case "WEEKLY":
      return { frequency: "WEEKLY", interval: 1, weekdays: null, ...end };
    case "BIWEEKLY":
      return { frequency: "WEEKLY", interval: 2, weekdays: null, ...end };
    case "MONTHLY":
      return { frequency: "MONTHLY", interval: 1, weekdays: null, ...end };
    case "CUSTOM":
      return {
        frequency: state.frequency,
        interval: Number(state.interval) || 1,
        weekdays: state.frequency === "WEEKLY" && state.weekdays.length ? [...state.weekdays].sort((a, b) => a - b) : null,
        ...end,
      };
  }
}

/** Regula do wyslania albo opis bledu do pokazania przy formularzu. */
export function recurrenceToPayload(
  state: RecurrenceState,
  anchor: string | null,
): { recurrence: RecurrenceRule | null } | { error: string } {
  const rule = ruleOf(state);
  if (!rule) return { recurrence: null };
  if (!anchor) return { error: "Powtarzanie liczy się od pierwszego terminu — podaj datę." };
  if (state.preset === "CUSTOM") {
    const n = Number(state.interval);
    if (!Number.isInteger(n) || n < 1 || n > MAX_INTERVAL) {
      return { error: `Odstęp powtarzania: liczba od 1 do ${MAX_INTERVAL}.` };
    }
  }
  if (state.end === "UNTIL") {
    if (!state.until) return { error: "Podaj datę końca powtarzania albo wybierz „bez końca”." };
    if (state.until < anchor) return { error: "Koniec powtarzania jest przed pierwszym terminem." };
  }
  if (state.end === "COUNT") {
    const n = Number(state.count);
    if (!Number.isInteger(n) || n < 2 || n > MAX_COUNT) {
      return { error: `Liczba wystąpień: od 2 do ${MAX_COUNT}.` };
    }
  }
  return { recurrence: rule };
}

const toggleClass = (on: boolean) =>
  `h-8 min-w-9 border px-2 text-[12px] font-semibold transition-colors ${
    on ? "border-accent bg-accent text-on-accent" : "border-border text-ink-soft hover:bg-surface-2"
  }`;

export function RecurrenceFields({
  value,
  onChange,
  anchor,
}: {
  value: RecurrenceState;
  onChange: (next: RecurrenceState) => void;
  /** Dzien pierwszego wystapienia "RRRR-MM-DD" albo null, gdy nie ma jeszcze daty. */
  anchor: string | null;
}) {
  const set = (patch: Partial<RecurrenceState>) => onChange({ ...value, ...patch });
  const weekday = anchor ? isoWeekday(anchor) : null;
  const dayOfMonth = anchor ? Number(anchor.slice(8, 10)) : null;
  const rule = ruleOf(value);
  const disabled = !anchor;

  function pickPreset(preset: Preset) {
    if (preset === "CUSTOM" && value.preset !== "CUSTOM") {
      // Niestandardowo zaczyna od tego, co bylo wybrane — latwiej poprawic niz ustawiac od zera.
      const base = ruleOf(value);
      onChange({
        ...value,
        preset,
        frequency: base?.frequency ?? "WEEKLY",
        interval: String(base?.interval ?? 1),
        weekdays: base?.weekdays ?? (weekday ? [weekday] : []),
      });
      return;
    }
    set({ preset });
  }

  function toggleWeekday(day: number) {
    const next = value.weekdays.includes(day)
      ? value.weekdays.filter((d) => d !== day)
      : [...value.weekdays, day];
    set({ weekdays: next });
  }

  return (
    <fieldset className="min-w-0" aria-label="Powtarzanie">
      <label className="block">
        <span className={dialogLabel}>Powtarzaj</span>
        <select
          value={disabled ? "NONE" : value.preset}
          onChange={(e) => pickPreset(e.target.value as Preset)}
          disabled={disabled}
          className={dialogField}
        >
          <option value="NONE">{disabled ? "Nie powtarza się — najpierw podaj datę" : "Nie powtarza się"}</option>
          <option value="DAILY">Codziennie</option>
          <option value="WORKDAYS">W dni robocze (pn–pt)</option>
          <option value="WEEKLY">Co tydzień{weekday ? ` ${ON_WEEKDAY[weekday]}` : ""}</option>
          <option value="BIWEEKLY">Co 2 tygodnie{weekday ? ` ${ON_WEEKDAY[weekday]}` : ""}</option>
          <option value="MONTHLY">Co miesiąc{dayOfMonth ? `, ${dayOfMonth}. dnia` : ""}</option>
          <option value="CUSTOM">Niestandardowo…</option>
        </select>
      </label>

      {!disabled && value.preset === "CUSTOM" && (
        <div className="mt-2.5 space-y-2.5 border-l-2 border-border pl-3">
          <div className="flex items-center gap-2 text-[13px] text-ink-soft">
            <span>Co</span>
            <input
              type="number"
              min={1}
              max={MAX_INTERVAL}
              value={value.interval}
              onChange={(e) => set({ interval: e.target.value })}
              aria-label="Odstęp"
              className={`${dialogField} mt-0 w-[72px] tabular-nums`}
            />
            <select
              value={value.frequency}
              onChange={(e) => set({ frequency: e.target.value as RecurrenceFrequency })}
              aria-label="Jednostka"
              className={`${dialogField} mt-0 w-auto`}
            >
              <option value="DAILY">dni</option>
              <option value="WEEKLY">tygodni(e)</option>
              <option value="MONTHLY">miesiące / miesięcy</option>
            </select>
          </div>
          {value.frequency === "WEEKLY" && (
            <div role="group" aria-label="Dni tygodnia" className="flex flex-wrap gap-1.5">
              {WEEKDAYS.map((d) => {
                const on = value.weekdays.includes(d.value);
                return (
                  <button
                    key={d.value}
                    type="button"
                    aria-pressed={on}
                    title={d.long}
                    onClick={() => toggleWeekday(d.value)}
                    className={toggleClass(on)}
                  >
                    {d.short}
                  </button>
                );
              })}
            </div>
          )}
        </div>
      )}

      {!disabled && rule && (
        <div className="mt-2.5 grid gap-2 sm:grid-cols-[1fr_1fr]">
          <label className="block">
            <span className="block text-[11.5px] text-muted">Koniec powtarzania</span>
            <select
              value={value.end}
              onChange={(e) => set({ end: e.target.value as EndMode })}
              className={`${dialogField} mt-1`}
            >
              <option value="NEVER">Bez końca</option>
              <option value="UNTIL">Do dnia…</option>
              <option value="COUNT">Po liczbie wystąpień…</option>
            </select>
          </label>
          {value.end === "UNTIL" && (
            <label className="block">
              <span className="block text-[11.5px] text-muted">Ostatni dzień</span>
              <DateField
                value={value.until}
                onChange={(e) => set({ until: e.target.value })}
                required
                className={`${dialogField} mt-1`}
              />
            </label>
          )}
          {value.end === "COUNT" && (
            <label className="block">
              <span className="block text-[11.5px] text-muted">Wystąpień łącznie z pierwszym</span>
              <input
                type="number"
                min={2}
                max={MAX_COUNT}
                value={value.count}
                onChange={(e) => set({ count: e.target.value })}
                className={`${dialogField} mt-1 tabular-nums`}
              />
            </label>
          )}
        </div>
      )}

      {!disabled && rule && (
        <p className="mt-2 text-[12px] leading-relaxed text-ink-soft">
          <span aria-hidden>↻ </span>
          <span className="font-semibold text-ink">{describeRecurrence(rule, anchor ?? undefined)}</span>.
          Kolejne wystąpienia pojawiają się same, z wyprzedzeniem do {HORIZON_TEXT[rule.frequency]}{" "}
          (najwyżej {MAX_AHEAD} naprzód) — każde jako osobna pozycja do odhaczenia.
        </p>
      )}
    </fieldset>
  );
}
