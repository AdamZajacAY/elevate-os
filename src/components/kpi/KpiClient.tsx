"use client";

import Link from "next/link";
import type { KpiTab } from "@/lib/kpi";
import type { KpiView, ObjectiveView, SalesAnalysis as Analysis } from "@/server/services/kpi";
import { KpiBoard } from "@/components/kpi/KpiBoard";
import { KpiSettings } from "@/components/kpi/KpiSettings";
import { OkrBoard } from "@/components/kpi/OkrBoard";
import { SalesAnalysis } from "@/components/kpi/SalesAnalysis";
import { ThemeToggle } from "@/components/ThemeToggle";

const TAB_LABEL: Record<KpiTab, string> = {
  pulpit: "Pulpit KPI",
  okr: "Cele OKR",
  analiza: "Analiza sprzedaży",
  ustawienia: "Ustawienia",
};

/** Zakladka w adresie — odswiezenie i link do kolegi otwieraja ten sam widok. */
export function KpiClient({
  tab,
  kpis,
  objectives,
  analysis,
  owners,
  theme,
}: {
  tab: KpiTab;
  kpis: KpiView[];
  objectives: ObjectiveView[];
  analysis: Analysis;
  owners: { id: string; fullName: string }[];
  theme: string;
}) {
  const activeObjectives = objectives.filter((o) => o.status !== "CLOSED").length;

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="font-mono text-[11px] uppercase tracking-wider text-accent">Cele i KPI</p>
          <h1 className="mt-1 font-display text-[28px] font-black tracking-tight text-ink">Wyniki i cele</h1>
          <p className="mt-1 text-[13.5px] text-ink-soft">
            {kpis.filter((k) => k.isVisible).length} wskaźników na pulpicie · {activeObjectives}{" "}
            {activeObjectives === 1 ? "cel w toku" : "celów w toku"}
          </p>
        </div>
        {/* Na telefonie nie ma bocznego menu z przelacznikiem — stad drugi tutaj. */}
        <ThemeToggle theme={theme} />
      </header>

      <nav className="flex w-fit flex-wrap rounded-lg border border-border bg-surface p-0.5" aria-label="Zakładki modułu">
        {(Object.keys(TAB_LABEL) as KpiTab[]).map((t) => (
          <Link
            key={t}
            href={`/kpi?zakladka=${t}`}
            scroll={false}
            aria-current={tab === t ? "page" : undefined}
            className={`rounded-[6px] px-4 py-1.5 text-[13px] font-semibold transition-colors ${
              tab === t ? "bg-accent-soft text-accent" : "text-muted hover:text-ink"
            }`}
          >
            {TAB_LABEL[t]}
          </Link>
        ))}
      </nav>

      {tab === "pulpit" && <KpiBoard kpis={kpis} owners={owners} />}
      {tab === "okr" && <OkrBoard objectives={objectives} owners={owners} />}
      {tab === "analiza" && <SalesAnalysis analysis={analysis} />}
      {tab === "ustawienia" && <KpiSettings kpis={kpis} owners={owners} />}
    </div>
  );
}
