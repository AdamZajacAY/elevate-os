"use client";

import { useState } from "react";
import { Pill } from "@/components/ui/Pill";
import { formatMetric, KPI_STATUS_LABEL, type KpiStatus, type OkrTone } from "@/lib/kpi";

/**
 * Wspolne elementy modulu Cele i KPI.
 *
 * Wykresy sa jednoseryjne (jeden kolor — akcent), wiec nie potrzebuja legendy;
 * tytul karty nazywa serie. Kolory statusu (dobry/ostrzezenie/krytyczny) sa
 * zarezerwowane dla oceny wzgledem celu i zawsze ida w parze z etykieta.
 */

export function statusTone(status: KpiStatus | OkrTone): "good" | "warn" | "crit" | "neutral" {
  if (status === "good" || status === "warn" || status === "crit") return status;
  return "neutral";
}

/** Status wskaznika — kropka + etykieta, nigdy sam kolor. */
export function StatusPill({ status, paced = false }: { status: KpiStatus; paced?: boolean }) {
  return (
    <Pill tone={statusTone(status)} dot={status !== "none"}>
      {KPI_STATUS_LABEL[status]}
      {paced && status !== "none" ? " · tempo" : ""}
    </Pill>
  );
}

type Point = { label: string; value: number | null; partial: boolean };

/**
 * Trend z ostatnich okresow. Linia 2 px niezalezna od skalowania, przerwa tam,
 * gdzie brak wartosci, a ostatni odcinek przerywany, gdy okres jeszcze trwa —
 * czesciowy miesiac zawsze "spada" i bez tego wygladalby jak zalamanie.
 * Najechanie pokazuje okres i wartosc.
 */
export function Sparkline({
  points,
  unit,
  target,
}: {
  points: Point[];
  unit: string;
  target: number | null;
}) {
  const [active, setActive] = useState<number | null>(null);
  const values = points.map((p) => p.value).filter((v): v is number => v !== null);
  if (values.length < 2) return null;

  const domain = target !== null ? [...values, target] : values;
  let min = Math.min(...domain);
  let max = Math.max(...domain);
  if (max === min) {
    max += 1;
    min -= 1;
  }
  const W = 100;
  const H = 36;
  const PAD = 4;
  const x = (i: number) => (points.length === 1 ? W / 2 : (i / (points.length - 1)) * W);
  const y = (v: number) => PAD + (1 - (v - min) / (max - min)) * (H - 2 * PAD);

  // Odcinki ciagle (bez dziur); ostatni odcinek osobno, gdy okres trwa.
  const lastPartial = points[points.length - 1]?.partial ?? false;
  const solidUntil = lastPartial ? points.length - 2 : points.length - 1;
  const segments: string[] = [];
  let current = "";
  for (let i = 0; i <= solidUntil; i++) {
    const v = points[i].value;
    if (v === null) {
      if (current) segments.push(current);
      current = "";
      continue;
    }
    current += `${current ? "L" : "M"}${x(i).toFixed(2)},${y(v).toFixed(2)}`;
  }
  if (current) segments.push(current);

  const n = points.length;
  const prev = points[n - 2]?.value;
  const last = points[n - 1]?.value;
  const dashed =
    lastPartial && prev !== null && prev !== undefined && last !== null && last !== undefined
      ? `M${x(n - 2).toFixed(2)},${y(prev).toFixed(2)}L${x(n - 1).toFixed(2)},${y(last).toFixed(2)}`
      : null;

  const activePoint = active !== null ? points[active] : null;
  const summary = points
    .map((p) => `${p.label}: ${formatMetric(p.value, unit)}${p.partial ? " (w toku)" : ""}`)
    .join(", ");

  return (
    <div className="relative mt-3 h-9" role="img" aria-label={`Trend: ${summary}`}>
      <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" className="absolute inset-0 h-full w-full overflow-visible">
        {target !== null && (
          <line
            x1={0}
            x2={W}
            y1={y(target)}
            y2={y(target)}
            stroke="var(--border)"
            strokeWidth={1}
            strokeDasharray="3 3"
            vectorEffect="non-scaling-stroke"
          />
        )}
        {segments.map((d, i) => (
          <path
            key={i}
            d={d}
            fill="none"
            stroke="var(--accent)"
            strokeWidth={2}
            strokeLinejoin="round"
            strokeLinecap="round"
            vectorEffect="non-scaling-stroke"
          />
        ))}
        {dashed && (
          <path
            d={dashed}
            fill="none"
            stroke="var(--accent)"
            strokeWidth={2}
            strokeDasharray="3 3"
            strokeLinecap="round"
            vectorEffect="non-scaling-stroke"
          />
        )}
      </svg>

      {/* Znacznik punktu jako element HTML — w SVG z preserveAspectRatio="none" kolo by sie rozciagnelo. */}
      {activePoint && activePoint.value !== null && active !== null && (
        <span
          className="pointer-events-none absolute h-2.5 w-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-surface bg-accent"
          style={{ left: `${(x(active) / W) * 100}%`, top: `${(y(activePoint.value) / H) * 100}%` }}
        />
      )}

      {/* Strefy najechania szersze niz punkt — latwiej trafic. */}
      <div className="absolute inset-0 flex">
        {points.map((p, i) => (
          <div
            key={i}
            className="h-full flex-1"
            onMouseEnter={() => setActive(i)}
            onMouseLeave={() => setActive(null)}
          />
        ))}
      </div>

      {activePoint && active !== null && (
        <div
          className="pointer-events-none absolute bottom-full z-10 mb-1.5 -translate-x-1/2 whitespace-nowrap rounded-lg border border-border bg-surface px-2.5 py-1.5 text-[11.5px] shadow-card"
          style={{ left: `${Math.min(Math.max((x(active) / W) * 100, 15), 85)}%` }}
        >
          <span className="text-muted">{activePoint.label}</span>{" "}
          <span className="font-semibold text-ink">{formatMetric(activePoint.value, unit)}</span>
          {activePoint.partial && <span className="text-muted"> · w toku</span>}
        </div>
      )}
    </div>
  );
}

/**
 * Slupki w czasie — jedna seria. Zaokraglony tylko koniec z wartoscia,
 * podstawa przy osi; 2 px przerwy miedzy slupkami. Biezacy miesiac
 * przygaszony, bo jeszcze trwa.
 */
export function MiniBars({
  title,
  data,
  unit,
}: {
  title: string;
  data: { label: string; value: number; partial: boolean }[];
  unit: string;
}) {
  const [active, setActive] = useState<number | null>(null);
  const max = Math.max(...data.map((d) => d.value), 0);
  const activeItem = active !== null ? data[active] : null;

  return (
    <div>
      <div className="flex items-baseline justify-between gap-2">
        <p className="text-[13px] font-semibold text-ink">{title}</p>
        <p className="font-mono text-[10.5px] text-muted">maks. {formatMetric(max, unit)}</p>
      </div>
      <div className="relative mt-3">
        <div className="flex h-[110px] items-end gap-[2px] border-b border-border">
          {data.map((d, i) => (
            <div
              key={i}
              className="flex h-full flex-1 items-end"
              onMouseEnter={() => setActive(i)}
              onMouseLeave={() => setActive(null)}
            >
              <div
                className={`w-full rounded-t-[4px] ${d.partial ? "bg-accent/45" : "bg-accent"} ${
                  active === i ? "opacity-80" : ""
                }`}
                style={{ height: max === 0 ? 0 : `${Math.max((d.value / max) * 100, d.value > 0 ? 2 : 0)}%` }}
              />
            </div>
          ))}
        </div>
        <div className="mt-1 flex gap-[2px]">
          {data.map((d, i) => (
            <span key={i} className="flex-1 truncate text-center font-mono text-[9.5px] text-muted">
              {d.label.split(" ")[0]}
            </span>
          ))}
        </div>

        {activeItem && active !== null && (
          <div
            className="pointer-events-none absolute top-0 z-10 -translate-x-1/2 whitespace-nowrap rounded-lg border border-border bg-surface px-2.5 py-1.5 text-[11.5px] shadow-card"
            style={{ left: `${Math.min(Math.max(((active + 0.5) / data.length) * 100, 14), 86)}%` }}
          >
            <span className="text-muted">{activeItem.label}</span>{" "}
            <span className="font-semibold text-ink">{formatMetric(activeItem.value, unit)}</span>
            {activeItem.partial && <span className="text-muted"> · w toku</span>}
          </div>
        )}
      </div>
    </div>
  );
}

/**
 * Pasek postepu z opcjonalnym znacznikiem "gdzie powinnismy byc" — upływ
 * czasu okresu. Wypelnienie w kolorze statusu; postep powyzej 100% konczy sie
 * na krawedzi, a liczba obok mowi reszte.
 */
export function ProgressBar({
  progress,
  expected,
  tone,
  size = "md",
}: {
  progress: number | null;
  expected?: number;
  tone: "good" | "warn" | "crit" | "neutral";
  size?: "sm" | "md";
}) {
  const fill = { good: "bg-good", warn: "bg-warn", crit: "bg-crit", neutral: "bg-accent" }[tone];
  const width = Math.min(Math.max(progress ?? 0, 0), 1) * 100;
  return (
    <div className={`relative w-full rounded-full bg-surface-2 ${size === "sm" ? "h-1.5" : "h-2.5"}`}>
      <div className={`h-full rounded-full ${fill}`} style={{ width: `${width}%` }} />
      {expected !== undefined && expected > 0 && expected < 1 && (
        <span
          className="absolute -top-1 bottom-[-4px] w-[2px] rounded-full bg-ink-soft"
          style={{ left: `calc(${expected * 100}% - 1px)` }}
          title={`Upłynęło ${Math.round(expected * 100)}% okresu`}
        />
      )}
    </div>
  );
}

export function formatPct(progress: number | null): string {
  if (progress === null) return "—";
  return `${Math.round(progress * 100)}%`;
}

/**
 * Odmiana liczebnika: 1 wskaznik · 2–4 wskazniki · 5+ wskaznikow
 * (z wyjatkiem 12–14, ktore ida jak "many").
 */
export function plural(n: number, one: string, few: string, many: string): string {
  if (n === 1) return one;
  const mod10 = n % 10;
  const mod100 = n % 100;
  if (mod10 >= 2 && mod10 <= 4 && !(mod100 >= 12 && mod100 <= 14)) return few;
  return many;
}
