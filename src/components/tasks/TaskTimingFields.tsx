"use client";

import { dialogField, dialogLabel } from "@/components/crm/Dialog";
import { DateField } from "@/components/ui/DateField";
import { DEFAULT_DURATION_MIN, isScheduledKind } from "@/lib/tasks";
import type { TaskKind } from "@/lib/domain";

/**
 * Termin w formularzu: daty i godziny jako napisy pol formularza.
 *
 * Zadanie: "od" (opcjonalnie) i "do" (termin), godziny na zyczenie.
 * Spotkanie i call: dzien z godzinami od-do (domyslnie) albo "caly dzien" od-do.
 * Godziny sa w czasie lokalnym przegladarki — zespol pracuje w Polsce, a serwer
 * dostaje gotowy znacznik czasu (ISO), wiec strefa serwera nie ma znaczenia.
 */
export type TimingValue = {
  hasTime: boolean;
  startDate: string;
  startTime: string;
  endDate: string;
  endTime: string;
};

export type TimingPayload = { startAt: string | null; dueDate: string | null; hasTime: boolean };

const pad = (n: number) => String(n).padStart(2, "0");
const localDate = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const localTime = (d: Date) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;
const combine = (date: string, time: string) => new Date(`${date}T${time}`);

function durationOf(kind: string): number {
  return DEFAULT_DURATION_MIN[kind as TaskKind] ?? 60;
}

/** Godzina przesunieta o minuty, w obrebie tego samego dnia (najpozniej 23:59). */
function shiftTime(time: string, minutes: number): string {
  const [h, m] = time.split(":").map(Number);
  const total = Math.min(h * 60 + m + minutes, 23 * 60 + 59);
  return `${pad(Math.floor(total / 60))}:${pad(total % 60)}`;
}

function minutesBetween(from: string, to: string): number {
  const [h1, m1] = from.split(":").map(Number);
  const [h2, m2] = to.split(":").map(Number);
  return h2 * 60 + m2 - (h1 * 60 + m1);
}

/**
 * Nowa pozycja: zadanie bez dat, spotkanie / call — najblizsza pelna godzina w czasie pracy.
 * Wieczorem podpowiada 10:00 nastepnego dnia roboczego, rano przed 8:00 — 10:00 tego dnia;
 * okno otwarte o 22:30 nie proponuje juz spotkania na 23:00.
 */
export function defaultTiming(kind: string, now: Date = new Date()): TimingValue {
  if (!isScheduledKind(kind)) {
    return { hasTime: false, startDate: "", startTime: "", endDate: "", endTime: "" };
  }
  let start = new Date(now);
  start.setMinutes(0, 0, 0);
  start.setHours(start.getHours() + 1);
  if (start.getHours() >= 18 || start.getDate() !== now.getDate()) {
    start = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 10);
  } else if (start.getHours() < 8) {
    start = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 10);
  }
  // Sobota i niedziela → poniedzialek, 10:00.
  if (start.getDay() === 0 || start.getDay() === 6) {
    while (start.getDay() === 0 || start.getDay() === 6) start.setDate(start.getDate() + 1);
    start.setHours(10, 0, 0, 0);
  }
  const startTime = localTime(start);
  return {
    hasTime: true,
    startDate: localDate(start),
    startTime,
    endDate: localDate(start),
    endTime: shiftTime(startTime, durationOf(kind)),
  };
}

/** Wartosci formularza z zapisanej pozycji. Daty bez godzin sa zapisane o polnocy UTC. */
export function timingFromTask(t: {
  startAt: string | null;
  dueDate: string | null;
  hasTime: boolean;
}): TimingValue {
  if (!t.hasTime) {
    return {
      hasTime: false,
      startDate: t.startAt?.slice(0, 10) ?? "",
      startTime: "",
      endDate: t.dueDate?.slice(0, 10) ?? "",
      endTime: "",
    };
  }
  const s = t.startAt ? new Date(t.startAt) : null;
  const e = t.dueDate ? new Date(t.dueDate) : null;
  return {
    hasTime: true,
    startDate: s ? localDate(s) : e ? localDate(e) : "",
    startTime: s ? localTime(s) : "",
    endDate: e ? localDate(e) : "",
    endTime: e ? localTime(e) : "",
  };
}

/**
 * Zmiana rodzaju w trakcie wypelniania. Na spotkanie / call: wpisany dzien zostaje,
 * brakujace godziny dostaja wartosci domyslne. Na zadanie: wszystko zostaje jak bylo.
 */
export function adaptTiming(prev: TimingValue, kind: string): TimingValue {
  if (!isScheduledKind(kind)) return prev;
  const day = prev.startDate || prev.endDate;
  if (!day) return defaultTiming(kind);
  if (!prev.hasTime) return { ...prev, startDate: day, endDate: prev.endDate || day };
  const startTime = prev.startTime || "09:00";
  const keepEnd = prev.endTime && minutesBetween(startTime, prev.endTime) > 0;
  return {
    hasTime: true,
    startDate: day,
    startTime,
    endDate: day,
    endTime: keepEnd ? prev.endTime : shiftTime(startTime, durationOf(kind)),
  };
}

/** Wartosci formularza → pola API. Blad zwraca opisem do pokazania przy formularzu. */
export function timingToPayload(kind: string, v: TimingValue): TimingPayload | { error: string } {
  const scheduled = isScheduledKind(kind);
  const what = kind === "CALL" ? "callu" : "spotkania";

  if (!v.hasTime) {
    const startAt = v.startDate || null;
    const dueDate = v.endDate || (scheduled ? v.startDate : "") || null;
    if (scheduled && !dueDate) return { error: `Podaj datę ${what}.` };
    if (startAt && dueDate && startAt > dueDate) return { error: "Data „od” jest po dacie „do”." };
    return { startAt, dueDate, hasTime: false };
  }

  if (scheduled) {
    if (!v.startDate || !v.startTime) return { error: `Podaj dzień i godzinę rozpoczęcia ${what}.` };
    const start = combine(v.startDate, v.startTime);
    const end = v.endTime
      ? combine(v.startDate, v.endTime)
      : new Date(start.getTime() + durationOf(kind) * 60_000);
    if (end.getTime() < start.getTime()) {
      return { error: "Godzina zakończenia jest przed godziną rozpoczęcia." };
    }
    return { startAt: start.toISOString(), dueDate: end.toISOString(), hasTime: true };
  }

  if ((v.startDate && !v.startTime) || (v.endDate && !v.endTime)) {
    return { error: "Podaj godzinę przy każdej wpisanej dacie albo odznacz „z godzinami”." };
  }
  const start = v.startDate ? combine(v.startDate, v.startTime) : null;
  const end = v.endDate ? combine(v.endDate, v.endTime) : null;
  if (start && end && start.getTime() > end.getTime()) {
    return { error: "Początek („od”) jest po terminie („do”)." };
  }
  return {
    startAt: start ? start.toISOString() : null,
    dueDate: end ? end.toISOString() : null,
    hasTime: true,
  };
}

const timeField = `${dialogField} tabular-nums`;

/** Pola terminu — kontrolowane, stan trzyma okno, ktore je osadza. */
export function TaskTimingFields({
  kind,
  value,
  onChange,
}: {
  kind: string;
  value: TimingValue;
  onChange: (next: TimingValue) => void;
}) {
  const scheduled = isScheduledKind(kind);
  const set = (patch: Partial<TimingValue>) => onChange({ ...value, ...patch });

  /** Nowa godzina poczatku przesuwa koniec z zachowaniem dlugosci — jak w kalendarzu. */
  function setStartTime(startTime: string) {
    if (!startTime) return set({ startTime });
    const length =
      value.startTime && value.endTime ? minutesBetween(value.startTime, value.endTime) : 0;
    set({ startTime, endTime: shiftTime(startTime, length > 0 ? length : durationOf(kind)) });
  }

  function toggleTimes(withTimes: boolean) {
    if (!withTimes) {
      onChange({
        ...value,
        hasTime: false,
        endDate: value.endDate || (scheduled ? value.startDate : ""),
      });
      return;
    }
    if (scheduled) {
      const startTime = value.startTime || "09:00";
      onChange({
        ...value,
        hasTime: true,
        startDate: value.startDate || value.endDate,
        startTime,
        endTime: value.endTime || shiftTime(startTime, durationOf(kind)),
      });
      return;
    }
    onChange({ ...value, hasTime: true });
  }

  const toggle = (
    <label className="flex cursor-pointer items-center gap-1.5 text-[12px] text-ink-soft">
      <input
        type="checkbox"
        checked={scheduled ? !value.hasTime : value.hasTime}
        onChange={(e) => toggleTimes(scheduled ? !e.target.checked : e.target.checked)}
        className="h-3.5 w-3.5 accent-[var(--accent)]"
      />
      {scheduled ? "Cały dzień" : "Z godzinami"}
    </label>
  );

  return (
    <fieldset className="min-w-0" aria-label={scheduled ? "Kiedy" : "Termin od – do"}>
      <div className="flex items-center justify-between gap-3">
        <span className={dialogLabel}>{scheduled ? "Kiedy" : "Termin od – do"}</span>
        {toggle}
      </div>

      {scheduled && value.hasTime ? (
        <div className="grid grid-cols-2 gap-x-3 gap-y-2 sm:grid-cols-[1.4fr_1fr_1fr]">
          <label className="col-span-2 block sm:col-span-1">
            <span className="sr-only">Dzień</span>
            <DateField
              value={value.startDate}
              onChange={(e) => set({ startDate: e.target.value, endDate: e.target.value })}
              required
              className={dialogField}
            />
          </label>
          <label className="block">
            <span className="mt-1 block text-[11px] text-muted sm:sr-only">od</span>
            <input
              type="time"
              step={300}
              required
              value={value.startTime}
              onChange={(e) => setStartTime(e.target.value)}
              aria-label="Godzina rozpoczęcia"
              className={timeField}
            />
          </label>
          <label className="block">
            <span className="mt-1 block text-[11px] text-muted sm:sr-only">do</span>
            <input
              type="time"
              step={300}
              value={value.endTime}
              onChange={(e) => set({ endTime: e.target.value })}
              aria-label="Godzina zakończenia"
              className={timeField}
            />
          </label>
        </div>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="block">
            <span className="mt-1.5 block text-[11.5px] text-muted">
              {scheduled ? "Od" : "Od (opcjonalnie)"}
            </span>
            <div className="flex gap-2">
              <DateField
                value={value.startDate}
                onChange={(e) => {
                  const startDate = e.target.value;
                  // Koniec nie moze wypasc przed poczatkiem — przy spotkaniu dociagamy go.
                  const endDate =
                    scheduled && (!value.endDate || value.endDate < startDate) ? startDate : value.endDate;
                  set({ startDate, endDate });
                }}
                required={scheduled}
                className={dialogField}
              />
              {value.hasTime && (
                <input
                  type="time"
                  step={300}
                  value={value.startTime}
                  required={!!value.startDate}
                  onChange={(e) => set({ startTime: e.target.value })}
                  aria-label="Godzina od"
                  className={`${timeField} max-w-[112px]`}
                />
              )}
            </div>
          </label>
          <label className="block">
            <span className="mt-1.5 block text-[11.5px] text-muted">
              {scheduled ? "Do" : "Do (termin)"}
            </span>
            <div className="flex gap-2">
              <DateField
                value={value.endDate}
                onChange={(e) => set({ endDate: e.target.value })}
                className={dialogField}
              />
              {value.hasTime && (
                <input
                  type="time"
                  step={300}
                  value={value.endTime}
                  required={!!value.endDate}
                  onChange={(e) => set({ endTime: e.target.value })}
                  aria-label="Godzina do"
                  className={`${timeField} max-w-[112px]`}
                />
              )}
            </div>
          </label>
        </div>
      )}
    </fieldset>
  );
}

export type ContactOption = {
  id: string;
  fullName: string;
  position: string | null;
  phone: string | null;
  email: string | null;
};

/**
 * Szczegoly spotkania / callu: z kim (kontakt klienta) i gdzie (miejsce, link, numer).
 * Lista kontaktow tylko przy zadaniu sprzedazowym — `contacts` undefined ukrywa wybor.
 */
export function MeetingDetailsFields({
  kind,
  contacts,
  contactId,
  onContactChange,
  location,
  onLocationChange,
}: {
  kind: string;
  contacts?: ContactOption[] | null;
  contactId: string;
  onContactChange: (id: string) => void;
  location: string;
  onLocationChange: (value: string) => void;
}) {
  const isCall = kind === "CALL";
  const picked = contacts?.find((c) => c.id === contactId) ?? null;
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      {contacts !== undefined && (
        <label className="block">
          <span className={dialogLabel}>Z kim (kontakt klienta)</span>
          <select
            value={contactId}
            onChange={(e) => onContactChange(e.target.value)}
            disabled={contacts === null}
            className={dialogField}
          >
            <option value="">
              {contacts === null
                ? "Wczytywanie…"
                : contacts.length === 0
                  ? "Klient nie ma kontaktów"
                  : "— bez wskazania —"}
            </option>
            {(contacts ?? []).map((c) => (
              <option key={c.id} value={c.id}>
                {c.fullName}
                {c.position ? ` · ${c.position}` : ""}
              </option>
            ))}
          </select>
          {picked && (picked.phone || picked.email) && (
            <span className="mt-1 block truncate text-[11.5px] text-muted">
              {[picked.phone, picked.email].filter(Boolean).join(" · ")}
            </span>
          )}
        </label>
      )}
      <label className={`block ${contacts === undefined ? "sm:col-span-2" : ""}`}>
        <span className={dialogLabel}>{isCall ? "Numer albo link" : "Miejsce albo link"}</span>
        <input
          value={location}
          onChange={(e) => onLocationChange(e.target.value)}
          maxLength={500}
          placeholder={
            isCall
              ? picked?.phone
                ? `np. ${picked.phone}`
                : "np. +48 600 000 000 albo link do Teams"
              : "np. biuro klienta, Warszawa · link do Meet"
          }
          className={dialogField}
        />
      </label>
    </div>
  );
}
