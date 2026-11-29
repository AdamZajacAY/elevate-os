import { prisma } from "@/lib/prisma";
import { requireModule } from "@/server/session";
import { KPI_PERIODS, type KpiPeriod } from "@/lib/domain";
import {
  getKpiViews,
  getObjectiveViews,
  getSalesAnalysis,
  loadMetricContext,
} from "@/server/services/kpi";
import { KPI_TABS, type KpiTab } from "@/lib/kpi";
import { KpiClient } from "@/components/kpi/KpiClient";

export const metadata = { title: "Cele i KPI — ELEVATE OS" };
export const dynamic = "force-dynamic";

export default async function KpiPage({
  searchParams,
}: {
  searchParams: Promise<{ zakladka?: string; okres?: string }>;
}) {
  const user = await requireModule("kpi");
  const { zakladka, okres } = await searchParams;

  const tab: KpiTab = (KPI_TABS as readonly string[]).includes(zakladka ?? "") ? (zakladka as KpiTab) : "pulpit";
  const period: KpiPeriod = (KPI_PERIODS as readonly string[]).includes(okres ?? "")
    ? (okres as KpiPeriod)
    : "QUARTER";

  // Jeden zestaw danych dla wszystkich zakladek — wyliczenia sa w pamieci,
  // wiec przelaczanie zakladek nie kosztuje kolejnych zapytan na wskaznik.
  const ctx = await loadMetricContext();
  const [kpis, objectives, owners] = await Promise.all([
    getKpiViews(ctx),
    getObjectiveViews(ctx),
    prisma.user.findMany({
      where: { isActive: true },
      select: { id: true, fullName: true },
      orderBy: { fullName: "asc" },
    }),
  ]);

  return (
    <KpiClient
      tab={tab}
      kpis={kpis}
      objectives={objectives}
      analysis={getSalesAnalysis(period, ctx)}
      owners={owners}
      theme={user.theme}
    />
  );
}
