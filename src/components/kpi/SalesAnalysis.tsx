"use client";

import { useState } from "react";
import Link from "next/link";
import { Card, CardHeader, StatTile } from "@/components/ui/Card";
import { EmptyState } from "@/components/ui/EmptyState";
import { KPI_PERIOD_LABEL, LOSS_FACTOR_LABEL, WIN_FACTOR_LABEL, labelOf, type KpiPeriod } from "@/lib/domain";
import { formatMetric } from "@/lib/kpi";
import type { BreakdownDimension, SalesAnalysis as Analysis } from "@/server/services/kpi";
import { MiniBars, plural } from "@/components/kpi/parts";

const PERIOD_OPTIONS: KpiPeriod[] = ["MONTH", "QUARTER", "YEAR", "LAST_90", "LAST_365", "ALL"];

const DIMENSION_LABEL: Record<BreakdownDimension, string> = {
  source: "Kanał pozyskania",
  serviceType: "Typ usługi",
  owner: "Opiekun",
};

function FactorList({
  title,
  subtitle,
  rows,
  labels,
  tone,
}: {
  title: string;
  subtitle: string;
  rows: { code: string; count: number }[];
  labels: Record<string, string>;
  tone: "good" | "crit";
}) {
  const max = Math.max(...rows.map((r) => r.count), 1);
  return (
    <Card>
      <CardHeader title={title} subtitle={subtitle} />
      <div className="space-y-2.5 p-5">
        {rows.length === 0 ? (
          <p className="text-[13px] text-muted">Brak rozstrzygniętych szans w okresie.</p>
        ) : (
          rows.map((r) => (
            <div key={r.code}>
              <div className="flex items-baseline justify-between gap-3 text-[13px]">
                <span className="text-ink">{labelOf(labels, r.code)}</span>
                <span className="font-mono text-[12px] tabular-nums text-ink-soft">{r.count}</span>
              </div>
              <div className="mt-1 h-1.5 rounded-full bg-surface-2">
                <div
                  className={`h-full rounded-full ${tone === "good" ? "bg-good" : "bg-crit"}`}
                  style={{ width: `${(r.count / max) * 100}%` }}
                />
              </div>
            </div>
          ))
        )}
      </div>
    </Card>
  );
}

export function SalesAnalysis({ analysis }: { analysis: Analysis }) {
  const [dimension, setDimension] = useState<BreakdownDimension>("source");
  const rows = analysis.breakdown[dimension];
  const maxLeads = Math.max(...rows.map((r) => r.leads), 1);
  const { cohort, closed } = analysis;

  return (
    <div className="space-y-5">
      {/* Filtr okresu — jeden rzad nad wszystkim, ktorego dotyczy */}
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-mono text-[10.5px] uppercase tracking-wider text-muted">Okres</span>
        <div className="flex flex-wrap rounded-lg border border-border bg-surface p-0.5">
          {PERIOD_OPTIONS.map((p) => (
            <Link
              key={p}
              href={`/kpi?zakladka=analiza&okres=${p}`}
              scroll={false}
              className={`rounded-[6px] px-3 py-1.5 text-[12.5px] font-semibold transition-colors ${
                analysis.period === p ? "bg-accent-soft text-accent" : "text-muted hover:text-ink"
              }`}
            >
              {KPI_PERIOD_LABEL[p]}
            </Link>
          ))}
        </div>
        <span className="text-[12.5px] text-muted">· {analysis.rangeLabel}</span>
      </div>

      <div className="grid grid-cols-2 gap-3.5 md:grid-cols-3 xl:grid-cols-6">
        <StatTile
          label="Nowe leady"
          value={formatMetric(cohort.leads, "COUNT")}
          hint={`${cohort.won} wygr. · ${cohort.lost} przegr. · ${cohort.open} w toku`}
        />
        <StatTile
          label="Konwersja leadów"
          value={formatMetric(cohort.leads === 0 ? null : (cohort.won / cohort.leads) * 100, "PERCENT")}
          hint="leady z okresu zakończone zakupem"
        />
        <StatTile
          label="Skuteczność ofert"
          value={formatMetric(closed.winRate, "PERCENT")}
          hint={`${closed.won} z ${closed.won + closed.lost} rozstrzygniętych`}
        />
        <StatTile label="Wartość wygranych" value={formatMetric(closed.wonValue, "MONEY")} hint="rozstrzygnięte w okresie" />
        <StatTile label="Średni kontrakt" value={formatMetric(closed.avgDeal, "MONEY")} />
        <StatTile label="Średni cykl leada" value={formatMetric(closed.cycleDays, "DAYS")} hint="od leada do zakupu" />
      </div>

      {analysis.missingSource > 0 && (
        <p className="rounded-lg border border-warn bg-warn-soft px-3 py-2 text-[13px] text-warn">
          {plural(
            analysis.missingSource,
            "1 lead z tego okresu nie ma kanału pozyskania",
            `${analysis.missingSource} leady z tego okresu nie mają kanału pozyskania`,
            `${analysis.missingSource} leadów z tego okresu nie ma kanału pozyskania`,
          )}{" "}
          — rozbicie na kanały jest niepełne. Uzupełnisz to w{" "}
          <Link href="/crm?zakladka=pipeline" className="font-semibold underline">
            pipeline CRM
          </Link>{" "}
          („+ kanał” na karcie szansy).
        </p>
      )}

      <Card className="overflow-x-auto">
        <CardHeader
          title="Skąd przychodzi sprzedaż"
          subtitle="Leady pozyskane w okresie i szanse rozstrzygnięte w okresie, w rozbiciu"
          action={
            <div className="flex rounded-lg border border-border bg-surface p-0.5">
              {(Object.keys(DIMENSION_LABEL) as BreakdownDimension[]).map((d) => (
                <button
                  key={d}
                  onClick={() => setDimension(d)}
                  className={`rounded-[6px] px-3 py-1 text-[12px] font-semibold ${
                    dimension === d ? "bg-accent-soft text-accent" : "text-muted hover:text-ink"
                  }`}
                >
                  {DIMENSION_LABEL[d]}
                </button>
              ))}
            </div>
          }
        />
        {rows.length === 0 ? (
          <div className="p-5">
            <EmptyState title="Brak ruchu w pipeline w tym okresie" />
          </div>
        ) : (
          <table className="w-full min-w-[900px] text-[13px]">
            <thead>
              <tr className="border-b border-border bg-surface-2 text-left font-mono text-[10.5px] uppercase tracking-wider text-muted">
                <th className="px-4 py-3">{DIMENSION_LABEL[dimension]}</th>
                <th className="w-[200px] px-4 py-3">Leady</th>
                <th className="px-4 py-3 text-right">W toku</th>
                <th className="px-4 py-3 text-right">Wygrane</th>
                <th className="px-4 py-3 text-right">Przegrane</th>
                <th className="px-4 py-3 text-right">Skuteczność</th>
                <th className="px-4 py-3 text-right">Wartość wygranych</th>
                <th className="px-4 py-3 text-right">Śr. kontrakt</th>
                <th className="px-4 py-3 text-right">Śr. cykl</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.key} className="border-b border-border last:border-0 hover:bg-surface-2">
                  <td className={`px-4 py-2.5 ${r.key === "BRAK" ? "text-muted" : "text-ink"}`}>{r.label}</td>
                  <td className="px-4 py-2.5">
                    <div className="flex items-center gap-2">
                      <div className="h-1.5 flex-1 rounded-full bg-surface-2">
                        <div
                          className="h-full rounded-full bg-accent"
                          style={{ width: `${(r.leads / maxLeads) * 100}%` }}
                        />
                      </div>
                      <span className="w-7 text-right font-mono text-[12px] tabular-nums text-ink">{r.leads}</span>
                    </div>
                  </td>
                  <td className="px-4 py-2.5 text-right font-mono text-[12px] text-ink-soft">{r.stillOpen}</td>
                  <td className="px-4 py-2.5 text-right font-mono text-[12px] text-ink">{r.won}</td>
                  <td className="px-4 py-2.5 text-right font-mono text-[12px] text-ink-soft">{r.lost}</td>
                  <td className="px-4 py-2.5 text-right font-mono text-[12px] text-ink">
                    {formatMetric(r.winRate, "PERCENT")}
                  </td>
                  <td className="px-4 py-2.5 text-right font-mono text-[12px] text-ink">
                    {formatMetric(r.wonValue, "MONEY")}
                  </td>
                  <td className="px-4 py-2.5 text-right font-mono text-[12px] text-ink-soft">
                    {formatMetric(r.avgDeal, "MONEY")}
                  </td>
                  <td className="px-4 py-2.5 text-right font-mono text-[12px] text-ink-soft">
                    {formatMetric(r.cycleDays, "DAYS")}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>

      <Card>
        <CardHeader title="Ostatnie 12 miesięcy" subtitle="Bieżący miesiąc przygaszony — jeszcze trwa" />
        <div className="grid gap-6 p-5 md:grid-cols-3">
          <MiniBars
            title="Nowe leady"
            unit="COUNT"
            data={analysis.monthly.map((m) => ({ label: m.label, value: m.leads, partial: m.partial }))}
          />
          <MiniBars
            title="Wygrane szanse"
            unit="COUNT"
            data={analysis.monthly.map((m) => ({ label: m.label, value: m.won, partial: m.partial }))}
          />
          <MiniBars
            title="Wartość wygranych"
            unit="MONEY"
            data={analysis.monthly.map((m) => ({ label: m.label, value: m.wonValue, partial: m.partial }))}
          />
        </div>
        <details className="border-t border-border px-5 py-3">
          <summary className="cursor-pointer text-[12.5px] font-semibold text-accent">Pokaż jako tabelę</summary>
          <table className="mt-3 w-full text-[12.5px]">
            <thead>
              <tr className="text-left font-mono text-[10.5px] uppercase tracking-wider text-muted">
                <th className="py-1.5">Miesiąc</th>
                <th className="py-1.5 text-right">Leady</th>
                <th className="py-1.5 text-right">Wygrane</th>
                <th className="py-1.5 text-right">Wartość wygranych</th>
              </tr>
            </thead>
            <tbody>
              {analysis.monthly.map((m) => (
                <tr key={m.label} className="border-t border-border">
                  <td className="py-1.5 text-ink">
                    {m.label}
                    {m.partial && <span className="text-muted"> (w toku)</span>}
                  </td>
                  <td className="py-1.5 text-right font-mono tabular-nums text-ink">{m.leads}</td>
                  <td className="py-1.5 text-right font-mono tabular-nums text-ink">{m.won}</td>
                  <td className="py-1.5 text-right font-mono tabular-nums text-ink">
                    {formatMetric(m.wonValue, "MONEY")}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </details>
      </Card>

      <div className="grid gap-5 lg:grid-cols-2">
        <FactorList
          title="Dlaczego wygrywamy"
          subtitle="Czynniki wskazane przy wygranych w okresie"
          rows={analysis.winFactors}
          labels={WIN_FACTOR_LABEL}
          tone="good"
        />
        <FactorList
          title="Dlaczego przegrywamy"
          subtitle="Czynniki wskazane przy przegranych w okresie"
          rows={analysis.lossFactors}
          labels={LOSS_FACTOR_LABEL}
          tone="crit"
        />
      </div>
    </div>
  );
}
