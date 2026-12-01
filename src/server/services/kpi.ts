import { prisma } from "@/lib/prisma";
import { isOnTime, startOfDay } from "@/lib/format";
import {
  KPI_PERIODS,
  LEAD_SOURCE_LABEL,
  SERVICE_TYPE_LABEL,
  TERMINAL_STAGES,
  labelOf,
  type KpiPeriod,
} from "@/lib/domain";
import { getProjectFinance, summarize, type ProjectFinance } from "@/server/services/finance";
import {
  METRICS,
  evaluateStatus,
  historyRange,
  isMetricKey,
  keyResultProgress,
  metricLabel,
  objectiveProgress,
  objectiveRange,
  okrStatus,
  resolveRange,
  truncateRange,
  type KpiStatus,
  type MetricKey,
  type OkrTone,
  type Range,
} from "@/lib/kpi";

/**
 * Wyliczenia pulpitu KPI, analizy sprzedazy i OKR.
 *
 * Wszystko, czego potrzebuja wskazniki, ladujemy RAZ na zadanie
 * (`loadMetricContext`), a kazdy wskaznik liczy sie z tego zestawu w pamieci.
 * Firma doradcza ma setki szans i projektow, nie miliony — kilka zapytan
 * zamiast kilkuset (14 kart × 6 okresow historii × osobne zapytanie).
 *
 * Zrodla prawdy sa te same co w reszcie systemu: przychod i koszt z
 * `getProjectFinance` (koszt wylacznie z TimeLog), pipeline z tych samych
 * regul co w module Finanse (etapy koncowe wypadaja z prognozy).
 */

const DAY = 86_400_000;
const TERMINAL = TERMINAL_STAGES as readonly string[];

type Opp = {
  id: string;
  clientId: string;
  status: string;
  stage: string;
  value: number | null;
  probability: number;
  expectedCloseDate: Date | null;
  ownerId: string | null;
  serviceType: string | null;
  source: string | null;
  /** Data pozyskania leada — `leadDate`, a bez niej `createdAt` */
  leadAt: Date;
  closedAt: Date | null;
  winFactors: string[];
  lossFactors: string[];
};

type ProjectRow = ProjectFinance & {
  startDate: Date | null;
  endDate: Date | null;
  closedAt: Date | null;
  createdAt: Date;
};

export type MetricContext = {
  now: Date;
  opportunities: Opp[];
  projects: ProjectRow[];
  clients: { id: string; status: string; lastContactAt: Date | null; anonymizedAt: Date | null }[];
  timeLogs: { userId: string; hours: number; workDate: Date }[];
  users: { id: string; fullName: string; fte: number; isActive: boolean; createdAt: Date }[];
  tasksDone: { completedAt: Date; dueDate: Date }[];
  meetings: { meetingDate: Date }[];
  /** Start wspolpracy per klient: pierwsza wygrana albo pierwszy projekt */
  cooperationStart: Map<string, Date>;
  /** Pierwszy wpis czasu per osoba — dolna granica jej zdolnosci */
  firstLog: Map<string, Date>;
  userName: Map<string, string>;
};

export type MetricFilters = {
  source?: string | null;
  serviceType?: string | null;
  ownerId?: string | null;
};

export async function loadMetricContext(now = new Date()): Promise<MetricContext> {
  const [opps, finance, projectDates, clients, timeLogs, users, tasks, meetings] = await Promise.all([
    prisma.opportunity.findMany({
      select: {
        id: true,
        clientId: true,
        status: true,
        stage: true,
        value: true,
        probability: true,
        expectedCloseDate: true,
        ownerId: true,
        serviceType: true,
        source: true,
        leadDate: true,
        createdAt: true,
        closedAt: true,
        winFactors: true,
        lossFactors: true,
      },
    }),
    getProjectFinance(),
    prisma.project.findMany({
      select: { id: true, startDate: true, endDate: true, closedAt: true, createdAt: true },
    }),
    prisma.client.findMany({
      select: { id: true, status: true, lastContactAt: true, anonymizedAt: true },
    }),
    prisma.timeLog.findMany({ select: { userId: true, hours: true, workDate: true } }),
    prisma.user.findMany({
      select: { id: true, fullName: true, fte: true, isActive: true, createdAt: true },
    }),
    prisma.task.findMany({
      // Tylko zadania — spotkanie albo call odhaczone po fakcie nie jest spoznieniem.
      where: { status: "DONE", completedAt: { not: null }, dueDate: { not: null }, kind: "TASK" },
      select: { completedAt: true, dueDate: true },
    }),
    prisma.meetingNote.findMany({ select: { meetingDate: true } }),
  ]);

  const opportunities: Opp[] = opps.map(({ leadDate, createdAt, ...o }) => ({
    ...o,
    leadAt: leadDate ?? createdAt,
  }));

  const datesById = new Map(projectDates.map((p) => [p.id, p]));
  const projects: ProjectRow[] = finance.map((p) => {
    const d = datesById.get(p.id);
    return {
      ...p,
      startDate: d?.startDate ?? null,
      endDate: d?.endDate ?? null,
      closedAt: d?.closedAt ?? null,
      createdAt: d?.createdAt ?? now,
    };
  });

  const cooperationStart = new Map<string, Date>();
  const earliest = (clientId: string, date: Date) => {
    const current = cooperationStart.get(clientId);
    if (!current || date < current) cooperationStart.set(clientId, date);
  };
  for (const p of projects) earliest(p.clientId, p.startDate ?? p.createdAt);
  for (const o of opportunities) if (o.status === "WON" && o.closedAt) earliest(o.clientId, o.closedAt);

  const firstLog = new Map<string, Date>();
  for (const log of timeLogs) {
    const current = firstLog.get(log.userId);
    if (!current || log.workDate < current) firstLog.set(log.userId, log.workDate);
  }

  return {
    now,
    opportunities,
    projects,
    clients,
    timeLogs,
    users,
    tasksDone: tasks.map((t) => ({ completedAt: t.completedAt!, dueDate: t.dueDate! })),
    meetings,
    cooperationStart,
    firstLog,
    userName: new Map(users.map((u) => [u.id, u.fullName])),
  };
}

// ═══════════════════════════════════════════════════════════════════════════
//  WYLICZENIA
// ═══════════════════════════════════════════════════════════════════════════

function inRange(date: Date | null, range: Range): boolean {
  return !!date && date >= range.start && date < range.end;
}

function sum(values: number[]): number {
  return values.reduce((acc, v) => acc + v, 0);
}

function avg(values: number[]): number | null {
  return values.length === 0 ? null : sum(values) / values.length;
}

function pct(part: number, whole: number): number | null {
  return whole === 0 ? null : (part / whole) * 100;
}

/** Szansa w toku — ta sama regula co prognoza w module Finanse. */
function isOpen(o: Opp): boolean {
  return o.status === "OPEN" && !TERMINAL.includes(o.stage);
}

function applyFilters(opps: Opp[], f: MetricFilters): Opp[] {
  if (!f.source && !f.serviceType && !f.ownerId) return opps;
  return opps.filter(
    (o) =>
      (!f.source || o.source === f.source) &&
      (!f.serviceType || o.serviceType === f.serviceType) &&
      (!f.ownerId || o.ownerId === f.ownerId),
  );
}

const wonIn = (opps: Opp[], r: Range) => opps.filter((o) => o.status === "WON" && inRange(o.closedAt, r));
const lostIn = (opps: Opp[], r: Range) => opps.filter((o) => o.status === "LOST" && inRange(o.closedAt, r));
const leadsIn = (opps: Opp[], r: Range) => opps.filter((o) => inRange(o.leadAt, r));

function cycleDays(o: Opp): number {
  return Math.max(0, (o.closedAt!.getTime() - o.leadAt.getTime()) / DAY);
}

function avgDeal(won: Opp[]): number | null {
  return avg(won.filter((o) => o.value !== null).map((o) => o.value!));
}

/** Dni robocze (pn–pt) w przedziale `[from, to)`. */
function workdays(from: Date, to: Date): number {
  let count = 0;
  const cursor = startOfDay(from);
  while (cursor < to) {
    const day = cursor.getDay();
    if (day !== 0 && day !== 6) count += 1;
    cursor.setDate(cursor.getDate() + 1);
  }
  return count;
}

function nextMidnight(now: Date): Date {
  const d = startOfDay(now);
  d.setDate(d.getDate() + 1);
  return d;
}

/** Wartosc wskaznika z katalogu w zadanym okresie. */
export function computeMetric(
  key: MetricKey,
  range: Range,
  filters: MetricFilters,
  ctx: MetricContext,
): number | null {
  const opps = METRICS[key].filterable ? applyFilters(ctx.opportunities, filters) : ctx.opportunities;

  switch (key) {
    case "LEADS_NEW":
      return leadsIn(opps, range).length;
    case "DEALS_WON":
      return wonIn(opps, range).length;
    case "DEALS_LOST":
      return lostIn(opps, range).length;
    case "WIN_RATE": {
      const won = wonIn(opps, range).length;
      return pct(won, won + lostIn(opps, range).length);
    }
    case "LEAD_CONVERSION": {
      const cohort = leadsIn(opps, range);
      return pct(cohort.filter((o) => o.status === "WON").length, cohort.length);
    }
    case "WON_VALUE":
      return sum(wonIn(opps, range).map((o) => o.value ?? 0));
    case "AVG_DEAL_SIZE":
      return avgDeal(wonIn(opps, range));
    case "SALES_CYCLE_DAYS":
      return avg(wonIn(opps, range).map(cycleDays));
    case "SALES_VELOCITY": {
      const won = wonIn(opps, range);
      const lost = lostIn(opps, range).length;
      const winRate = won.length + lost === 0 ? null : won.length / (won.length + lost);
      const deal = avgDeal(won);
      const cycle = avg(won.map(cycleDays));
      if (winRate === null || deal === null || cycle === null) return null;
      // Cykl krotszy niz dzien (wpis i wygrana tego samego dnia) liczymy jako dzien,
      // zeby jedna blyskawiczna szansa nie wystrzelila predkosci w kosmos.
      return (opps.filter(isOpen).length * winRate * deal) / Math.max(cycle, 1);
    }
    case "PIPELINE_VALUE":
      return sum(opps.filter(isOpen).map((o) => o.value ?? 0));
    case "PIPELINE_WEIGHTED":
      return sum(opps.filter(isOpen).map((o) => ((o.value ?? 0) * o.probability) / 100));
    case "OPEN_OPPORTUNITIES":
      return opps.filter(isOpen).length;
    case "OVERDUE_OPPORTUNITIES": {
      const today = startOfDay(ctx.now);
      return opps.filter((o) => isOpen(o) && o.expectedCloseDate !== null && o.expectedCloseDate < today)
        .length;
    }

    case "NEW_CLIENTS":
      return [...ctx.cooperationStart.values()].filter((d) => inRange(d, range)).length;
    case "CLIENT_LIFETIME_MONTHS": {
      const months: number[] = [];
      for (const projects of groupByClient(ctx.projects).values()) {
        const start = new Date(Math.min(...projects.map((p) => (p.startDate ?? p.createdAt).getTime())));
        // Klient, z ktorym wspolpraca dopiero sie zacznie, nie ma jeszcze dlugosci zycia.
        if (start > ctx.now) continue;
        const ongoing = projects.some((p) => p.status !== "CLOSED");
        const end = ongoing
          ? ctx.now
          : new Date(Math.max(...projects.map((p) => (p.closedAt ?? p.endDate ?? ctx.now).getTime())));
        months.push(Math.max(0, end.getTime() - start.getTime()) / DAY / 30.44);
      }
      return avg(months);
    }
    case "CLIENT_LTV": {
      const values: number[] = [];
      for (const projects of groupByClient(ctx.projects).values()) {
        const known = projects.filter((p) => p.revenue !== null);
        // Klient bez zadnej znanej wartosci umowy nie ma LTV rownego zero — ma nieznane.
        if (known.length > 0) values.push(sum(known.map((p) => p.revenue!)));
      }
      return avg(values);
    }
    case "REPEAT_CLIENT_RATE": {
      const counts = [...groupByClient(ctx.projects).values()].map((p) => p.length);
      return pct(counts.filter((c) => c >= 2).length, counts.length);
    }
    case "CLIENTS_NO_CONTACT": {
      const threshold = new Date(ctx.now.getTime() - 30 * DAY);
      return ctx.clients.filter(
        (c) =>
          (c.status === "AKTYWNY" || c.status === "STALY") &&
          !c.anonymizedAt &&
          (!c.lastContactAt || c.lastContactAt < threshold),
      ).length;
    }
    case "CLIENT_MEETINGS":
      return ctx.meetings.filter((m) => inRange(m.meetingDate, range)).length;

    case "MARGIN_PCT_ACTIVE":
      return summarize(ctx.projects, []).marginPct;
    case "MARGIN_PCT_CLOSED": {
      const closed = ctx.projects.filter(
        (p) => p.status === "CLOSED" && inRange(p.closedAt, range) && p.revenue !== null,
      );
      const revenue = sum(closed.map((p) => p.revenue!));
      return revenue === 0 ? null : ((revenue - sum(closed.map((p) => p.totalCost))) / revenue) * 100;
    }
    case "MRR":
      return summarize(ctx.projects, []).mrr;

    case "UTILIZATION": {
      // Zdolnosc liczymy tylko do dzisiaj — przyszle dni trwajacego miesiaca
      // nie moga obnizac wykorzystania.
      const end = new Date(Math.min(range.end.getTime(), nextMidnight(ctx.now).getTime()));
      if (end <= range.start) return null;
      const logs = ctx.timeLogs.filter((l) => l.workDate >= range.start && l.workDate < end);
      const logged = new Set(logs.map((l) => l.userId));
      const capacity = ctx.users
        // Osoba nieaktywna liczy sie do zdolnosci tylko tam, gdzie pracowala —
        // inaczej jej historyczne godziny wypychalyby wykorzystanie ponad 100%.
        .filter((u) => u.isActive || logged.has(u.id))
        .reduce((acc, u) => {
          const joined = Math.min(u.createdAt.getTime(), ctx.firstLog.get(u.id)?.getTime() ?? Infinity);
          const from = new Date(Math.max(range.start.getTime(), startOfDay(new Date(joined)).getTime()));
          return acc + u.fte * 8 * workdays(from, end);
        }, 0);
      return capacity === 0 ? null : (sum(logs.map((l) => l.hours)) / capacity) * 100;
    }
    case "HOURS_LOGGED":
      return sum(ctx.timeLogs.filter((l) => inRange(l.workDate, range)).map((l) => l.hours));
    case "TASKS_ON_TIME": {
      const done = ctx.tasksDone.filter((t) => inRange(t.completedAt, range));
      return pct(done.filter((t) => isOnTime(t.completedAt, t.dueDate)).length, done.length);
    }
  }
}

function groupByClient(projects: ProjectRow[]): Map<string, ProjectRow[]> {
  const out = new Map<string, ProjectRow[]>();
  for (const p of projects) {
    const bucket = out.get(p.clientId);
    if (bucket) bucket.push(p);
    else out.set(p.clientId, [p]);
  }
  return out;
}

/** Wartosc wskaznika recznego z wpisow okresu. */
export function manualValue(
  entries: { date: Date; value: number }[],
  range: Range,
  aggregation: string | null,
): number | null {
  const inPeriod = entries.filter((e) => inRange(e.date, range));
  if (inPeriod.length === 0) return null;
  if (aggregation === "AVG") return avg(inPeriod.map((e) => e.value));
  if (aggregation === "LAST") {
    return inPeriod.reduce((latest, e) => (e.date > latest.date ? e : latest)).value;
  }
  return sum(inPeriod.map((e) => e.value));
}

/** Opis filtrow po ludzku — do etykiet na karcie. */
export function describeFilters(f: MetricFilters, ctx: MetricContext): string[] {
  const out: string[] = [];
  if (f.source) out.push(`kanał: ${labelOf(LEAD_SOURCE_LABEL, f.source)}`);
  if (f.serviceType) out.push(`usługa: ${labelOf(SERVICE_TYPE_LABEL, f.serviceType)}`);
  if (f.ownerId) out.push(`opiekun: ${ctx.userName.get(f.ownerId) ?? "konto usunięte"}`);
  return out;
}

// ═══════════════════════════════════════════════════════════════════════════
//  PULPIT KPI
// ═══════════════════════════════════════════════════════════════════════════

export type KpiPoint = { label: string; value: number | null; partial: boolean };

export type KpiView = {
  id: string;
  name: string;
  description: string | null;
  metric: string;
  metricLabel: string;
  metricDescription: string;
  category: string;
  period: string;
  periodic: boolean;
  rangeLabel: string;
  unit: string;
  direction: string;
  target: number | null;
  warnThreshold: number;
  filterSource: string | null;
  filterServiceType: string | null;
  filterOwnerId: string | null;
  filterLabels: string[];
  aggregation: string | null;
  position: number;
  isVisible: boolean;
  value: number | null;
  /** Prognoza na koniec trwajacego okresu — tylko dla wskaznikow narastajacych */
  projected: number | null;
  status: KpiStatus;
  previous: { value: number | null; label: string; partial: boolean } | null;
  history: KpiPoint[];
  entries: { id: string; date: string; value: number; note: string | null; authorName: string | null }[];
};

type KpiDefinitionInput = {
  id: string;
  name: string;
  description: string | null;
  metric: string;
  category: string;
  period: string;
  target: number | null;
  direction: string;
  warnThreshold: number;
  filterSource: string | null;
  filterServiceType: string | null;
  filterOwnerId: string | null;
  unit: string | null;
  aggregation: string | null;
  position: number;
  isVisible: boolean;
  entries: { id: string; date: Date; value: number; note: string | null; author: { fullName: string } | null }[];
};

const HISTORY_POINTS = 6;

export function evaluateKpi(def: KpiDefinitionInput, ctx: MetricContext): KpiView {
  const catalog = isMetricKey(def.metric) ? METRICS[def.metric] : null;
  const period: KpiPeriod = (KPI_PERIODS as readonly string[]).includes(def.period)
    ? (def.period as KpiPeriod)
    : "MONTH";
  const filters: MetricFilters = {
    source: def.filterSource,
    serviceType: def.filterServiceType,
    ownerId: def.filterOwnerId,
  };

  const periodic = catalog ? catalog.periodic : true;
  const additive = catalog ? catalog.additive : def.aggregation === "SUM";
  const valueAt = (r: Range) =>
    catalog && isMetricKey(def.metric)
      ? computeMetric(def.metric, r, filters, ctx)
      : manualValue(def.entries, r, def.aggregation);

  const current = resolveRange(period, 0, ctx.now);
  const value = valueAt(current);

  // Tempo tylko po minimum 5% okresu — drugiego dnia kwartalu jedna szansa
  // dalaby prognoze x45 i bezwartosciowy zielony.
  const projected =
    periodic && additive && current.inProgress && current.elapsed >= 0.05 && value !== null
      ? value / current.elapsed
      : null;

  let previous: KpiView["previous"] = null;
  const history: KpiPoint[] = [];
  if (periodic && period !== "ALL") {
    const prevRange = resolveRange(period, -1, ctx.now);
    const partial = additive && current.inProgress;
    previous = {
      value: valueAt(partial ? truncateRange(prevRange, current.elapsed) : prevRange),
      label: prevRange.label,
      partial,
    };
    for (let offset = -(HISTORY_POINTS - 1); offset <= 0; offset++) {
      const r = offset === 0 ? current : historyRange(period, offset, ctx.now);
      history.push({ label: r.label, value: offset === 0 ? value : valueAt(r), partial: r.inProgress });
    }
  }

  return {
    id: def.id,
    name: def.name,
    description: def.description,
    metric: def.metric,
    metricLabel: metricLabel(def.metric),
    metricDescription: catalog?.description ?? "Wartość z wpisów ręcznych.",
    category: def.category,
    period,
    periodic,
    rangeLabel: periodic ? current.label : "stan na dziś",
    unit: catalog?.unit ?? def.unit ?? "COUNT",
    direction: def.direction,
    target: def.target,
    warnThreshold: def.warnThreshold,
    filterSource: def.filterSource,
    filterServiceType: def.filterServiceType,
    filterOwnerId: def.filterOwnerId,
    filterLabels: catalog?.filterable ? describeFilters(filters, ctx) : [],
    aggregation: def.aggregation,
    position: def.position,
    isVisible: def.isVisible,
    value,
    projected,
    status: evaluateStatus(projected ?? value, def.target, def.direction, def.warnThreshold),
    previous,
    history,
    entries: def.entries.map((e) => ({
      id: e.id,
      date: e.date.toISOString(),
      value: e.value,
      note: e.note,
      authorName: e.author?.fullName ?? null,
    })),
  };
}

export async function getKpiViews(ctx: MetricContext): Promise<KpiView[]> {
  const defs = await prisma.kpiDefinition.findMany({
    include: {
      entries: {
        select: { id: true, date: true, value: true, note: true, author: { select: { fullName: true } } },
        orderBy: { date: "desc" },
      },
    },
    orderBy: [{ position: "asc" }, { createdAt: "asc" }],
  });
  return defs.map((d) => evaluateKpi(d, ctx));
}

// ═══════════════════════════════════════════════════════════════════════════
//  ANALIZA SPRZEDAZY
// ═══════════════════════════════════════════════════════════════════════════

export const BREAKDOWN_DIMENSIONS = ["source", "serviceType", "owner"] as const;
export type BreakdownDimension = (typeof BREAKDOWN_DIMENSIONS)[number];

export type BreakdownRow = {
  key: string;
  label: string;
  /** Leady pozyskane w okresie */
  leads: number;
  /** Rozstrzygniete w okresie */
  won: number;
  lost: number;
  /** Leady z okresu, ktore wciaz sa w toku */
  stillOpen: number;
  winRate: number | null;
  wonValue: number;
  avgDeal: number | null;
  cycleDays: number | null;
};

export type SalesAnalysis = {
  period: KpiPeriod;
  rangeLabel: string;
  cohort: { leads: number; won: number; lost: number; open: number };
  closed: {
    won: number;
    lost: number;
    winRate: number | null;
    wonValue: number;
    avgDeal: number | null;
    cycleDays: number | null;
  };
  breakdown: Record<BreakdownDimension, BreakdownRow[]>;
  monthly: { label: string; leads: number; won: number; wonValue: number; partial: boolean }[];
  winFactors: { code: string; count: number }[];
  lossFactors: { code: string; count: number }[];
  /** Leady z okresu bez kanalu — podpowiedz, ze analiza kanalow jest niepelna */
  missingSource: number;
};

function groupKey(o: Opp, dim: BreakdownDimension): string {
  if (dim === "source") return o.source ?? "BRAK";
  if (dim === "serviceType") return o.serviceType ?? "BRAK";
  return o.ownerId ?? "BRAK";
}

function groupLabel(key: string, dim: BreakdownDimension, ctx: MetricContext): string {
  if (key === "BRAK") return dim === "owner" ? "Bez opiekuna" : "Nieokreślony";
  if (dim === "source") return labelOf(LEAD_SOURCE_LABEL, key);
  if (dim === "serviceType") return labelOf(SERVICE_TYPE_LABEL, key);
  return ctx.userName.get(key) ?? "Konto usunięte";
}

function breakdownRow(key: string, label: string, opps: Opp[], range: Range): BreakdownRow {
  const leads = leadsIn(opps, range);
  const won = wonIn(opps, range);
  const lost = lostIn(opps, range);
  return {
    key,
    label,
    leads: leads.length,
    won: won.length,
    lost: lost.length,
    stillOpen: leads.filter(isOpen).length,
    winRate: pct(won.length, won.length + lost.length),
    wonValue: sum(won.map((o) => o.value ?? 0)),
    avgDeal: avgDeal(won),
    cycleDays: avg(won.map(cycleDays)),
  };
}

function countFactors(lists: string[][]): { code: string; count: number }[] {
  const counts = new Map<string, number>();
  for (const list of lists) for (const code of list) counts.set(code, (counts.get(code) ?? 0) + 1);
  return [...counts.entries()]
    .map(([code, count]) => ({ code, count }))
    .sort((a, b) => b.count - a.count);
}

export function getSalesAnalysis(period: KpiPeriod, ctx: MetricContext): SalesAnalysis {
  const range = resolveRange(period, 0, ctx.now);
  const opps = ctx.opportunities;
  const cohort = leadsIn(opps, range);
  const won = wonIn(opps, range);
  const lost = lostIn(opps, range);

  const breakdown = {} as Record<BreakdownDimension, BreakdownRow[]>;
  for (const dim of BREAKDOWN_DIMENSIONS) {
    const groups = new Map<string, Opp[]>();
    for (const o of opps) {
      const key = groupKey(o, dim);
      const bucket = groups.get(key);
      if (bucket) bucket.push(o);
      else groups.set(key, [o]);
    }
    breakdown[dim] = [...groups.entries()]
      .map(([key, rows]) => breakdownRow(key, groupLabel(key, dim, ctx), rows, range))
      // Grupa bez zadnego ruchu w okresie tylko zaciemnia tabele.
      .filter((r) => r.leads + r.won + r.lost > 0)
      .sort((a, b) => b.leads - a.leads || b.won - a.won || a.label.localeCompare(b.label, "pl"));
  }

  const monthly: SalesAnalysis["monthly"] = [];
  for (let offset = -11; offset <= 0; offset++) {
    const r = resolveRange("MONTH", offset, ctx.now);
    const wonMonth = wonIn(opps, r);
    monthly.push({
      label: r.short,
      leads: leadsIn(opps, r).length,
      won: wonMonth.length,
      wonValue: sum(wonMonth.map((o) => o.value ?? 0)),
      partial: r.inProgress,
    });
  }

  return {
    period,
    rangeLabel: range.label,
    cohort: {
      leads: cohort.length,
      won: cohort.filter((o) => o.status === "WON").length,
      lost: cohort.filter((o) => o.status === "LOST").length,
      open: cohort.filter(isOpen).length,
    },
    closed: {
      won: won.length,
      lost: lost.length,
      winRate: pct(won.length, won.length + lost.length),
      wonValue: sum(won.map((o) => o.value ?? 0)),
      avgDeal: avgDeal(won),
      cycleDays: avg(won.map(cycleDays)),
    },
    breakdown,
    monthly,
    winFactors: countFactors(won.map((o) => o.winFactors)),
    lossFactors: countFactors(lost.map((o) => o.lossFactors)),
    missingSource: cohort.filter((o) => !o.source).length,
  };
}

// ═══════════════════════════════════════════════════════════════════════════
//  OKR
// ═══════════════════════════════════════════════════════════════════════════

export type CheckInView = {
  id: string;
  value: number | null;
  confidence: string;
  note: string | null;
  authorName: string | null;
  createdAt: string;
};

export type KeyResultView = {
  id: string;
  title: string;
  kind: string;
  metric: string | null;
  metricLabel: string | null;
  filterSource: string | null;
  filterServiceType: string | null;
  filterOwnerId: string | null;
  filterLabels: string[];
  unit: string;
  startValue: number;
  targetValue: number;
  value: number | null;
  progress: number | null;
  /** Postep wobec uplywu czasu celu — ta sama regula co dla calego celu */
  tone: OkrTone;
  weight: number;
  position: number;
  /** Wartosc zamrozona przy zamknieciu celu */
  frozen: boolean;
  checkIns: CheckInView[];
};

export type ObjectiveView = {
  id: string;
  title: string;
  description: string | null;
  periodStart: string;
  periodEnd: string;
  rangeLabel: string;
  ownerId: string | null;
  ownerName: string | null;
  status: string;
  progress: number | null;
  /** Jaka czesc okresu minela — punkt odniesienia dla postepu */
  expected: number;
  tone: OkrTone;
  statusLabel: string;
  keyResults: KeyResultView[];
};

type KeyResultInput = {
  kind: string;
  metric: string | null;
  filterSource: string | null;
  filterServiceType: string | null;
  filterOwnerId: string | null;
  currentValue: number | null;
};

/** Biezaca wartosc rezultatu: reczny z check-inu, "z danych" z katalogu w okresie celu. */
export function keyResultValue(
  kr: KeyResultInput,
  range: Range,
  closed: boolean,
  ctx: MetricContext,
): number | null {
  if (kr.kind === "METRIC" && isMetricKey(kr.metric)) {
    if (closed && kr.currentValue !== null) return kr.currentValue;
    return computeMetric(
      kr.metric,
      range,
      { source: kr.filterSource, serviceType: kr.filterServiceType, ownerId: kr.filterOwnerId },
      ctx,
    );
  }
  return kr.currentValue;
}

export async function getObjectiveViews(ctx: MetricContext): Promise<ObjectiveView[]> {
  const objectives = await prisma.objective.findMany({
    include: {
      owner: { select: { fullName: true } },
      keyResults: {
        include: {
          checkIns: {
            include: { author: { select: { fullName: true } } },
            orderBy: { createdAt: "desc" },
          },
        },
        orderBy: [{ position: "asc" }, { createdAt: "asc" }],
      },
    },
    orderBy: [{ status: "asc" }, { periodEnd: "asc" }, { position: "asc" }],
  });

  return objectives.map((o) => {
    const range = objectiveRange(o.periodStart, o.periodEnd, ctx.now);
    const closed = o.status === "CLOSED";

    const keyResults: KeyResultView[] = o.keyResults.map((kr) => {
      const value = keyResultValue(kr, range, closed, ctx);
      const progress = keyResultProgress(kr.startValue, kr.targetValue, value);
      const filters = {
        source: kr.filterSource,
        serviceType: kr.filterServiceType,
        ownerId: kr.filterOwnerId,
      };
      return {
        id: kr.id,
        title: kr.title,
        kind: kr.kind,
        metric: kr.metric,
        metricLabel: kr.metric ? metricLabel(kr.metric) : null,
        filterSource: kr.filterSource,
        filterServiceType: kr.filterServiceType,
        filterOwnerId: kr.filterOwnerId,
        filterLabels: describeFilters(filters, ctx),
        unit: kr.kind === "METRIC" && isMetricKey(kr.metric) ? METRICS[kr.metric].unit : kr.unit,
        startValue: kr.startValue,
        targetValue: kr.targetValue,
        value,
        progress,
        tone: okrStatus(progress, range, closed, ctx.now).tone,
        weight: kr.weight,
        position: kr.position,
        frozen: closed && kr.kind === "METRIC" && kr.currentValue !== null,
        checkIns: kr.checkIns.map((c) => ({
          id: c.id,
          value: c.value,
          confidence: c.confidence,
          note: c.note,
          authorName: c.author?.fullName ?? null,
          createdAt: c.createdAt.toISOString(),
        })),
      };
    });

    const progress = objectiveProgress(keyResults);
    const status = okrStatus(progress, range, closed, ctx.now);

    return {
      id: o.id,
      title: o.title,
      description: o.description,
      periodStart: o.periodStart.toISOString(),
      periodEnd: o.periodEnd.toISOString(),
      rangeLabel: range.label,
      ownerId: o.ownerId,
      ownerName: o.owner?.fullName ?? null,
      status: o.status,
      progress,
      expected: range.elapsed,
      tone: status.tone,
      statusLabel: status.label,
      keyResults,
    };
  });
}

// ═══════════════════════════════════════════════════════════════════════════
//  NORMALIZACJA ZAPISU
// ═══════════════════════════════════════════════════════════════════════════

type KpiState = {
  metric: string;
  category?: string | null;
  direction?: string | null;
  unit?: string | null;
  aggregation?: string | null;
  filterSource?: string | null;
  filterServiceType?: string | null;
  filterOwnerId?: string | null;
};

/**
 * Pola zalezne od rodzaju wskaznika — jedno miejsce dla tworzenia i edycji.
 * Wskaznik z katalogu bierze jednostke z katalogu i nie ma sumowania wpisow;
 * filtry szans zostaja tylko tam, gdzie wskaznik liczy sie z szans. Bez tego
 * zmiana "Nowe leady (kanal: LinkedIn)" na "MRR" zostawialaby filtr, ktory
 * nic nie robi, a wyglada jakby robil.
 */
export function normalizeKpiFields(state: KpiState) {
  if (isMetricKey(state.metric)) {
    const m = METRICS[state.metric];
    return {
      category: state.category ?? m.category,
      direction: state.direction ?? m.direction,
      unit: null,
      aggregation: null,
      filterSource: m.filterable ? (state.filterSource ?? null) : null,
      filterServiceType: m.filterable ? (state.filterServiceType ?? null) : null,
      filterOwnerId: m.filterable ? (state.filterOwnerId ?? null) : null,
    };
  }
  return {
    category: state.category ?? "SPRZEDAZ",
    direction: state.direction ?? "UP",
    unit: state.unit ?? "COUNT",
    aggregation: state.aggregation ?? "SUM",
    filterSource: null,
    filterServiceType: null,
    filterOwnerId: null,
  };
}

type KeyResultState = {
  kind: string;
  metric?: string | null;
  unit?: string | null;
  filterSource?: string | null;
  filterServiceType?: string | null;
  filterOwnerId?: string | null;
};

/** To samo dla rezultatu OKR: "z danych" bierze jednostke z katalogu, reczny nie ma filtrow. */
export function normalizeKeyResultFields(state: KeyResultState) {
  if (state.kind === "METRIC" && isMetricKey(state.metric)) {
    const m = METRICS[state.metric];
    return {
      kind: "METRIC",
      metric: state.metric,
      unit: m.unit,
      filterSource: m.filterable ? (state.filterSource ?? null) : null,
      filterServiceType: m.filterable ? (state.filterServiceType ?? null) : null,
      filterOwnerId: m.filterable ? (state.filterOwnerId ?? null) : null,
    };
  }
  return {
    kind: "MANUAL",
    metric: null,
    unit: state.unit ?? "COUNT",
    filterSource: null,
    filterServiceType: null,
    filterOwnerId: null,
  };
}

/** Czy wskazany opiekun/wlasciciel istnieje — 422 zamiast bledu klucza obcego z Prismy. */
export async function userExists(id: string | null | undefined): Promise<boolean> {
  if (!id) return true;
  return (await prisma.user.count({ where: { id } })) > 0;
}

/**
 * Zamrozenie wynikow "z danych" przy zamknieciu celu. Zamkniety kwartal ma
 * pokazywac wynik z chwili zamkniecia — szansa rozstrzygnieta tydzien pozniej
 * z data wsteczna nie moze po cichu zmienic oceny celu.
 */
export async function freezeKeyResults(objectiveId: string): Promise<void> {
  const objective = await prisma.objective.findUnique({
    where: { id: objectiveId },
    include: { keyResults: true },
  });
  if (!objective) return;
  const metricKrs = objective.keyResults.filter((kr) => kr.kind === "METRIC");
  if (metricKrs.length === 0) return;

  const ctx = await loadMetricContext();
  const range = objectiveRange(objective.periodStart, objective.periodEnd, ctx.now);
  await prisma.$transaction(
    metricKrs.map((kr) =>
      prisma.keyResult.update({
        where: { id: kr.id },
        data: { currentValue: keyResultValue({ ...kr, currentValue: null }, range, false, ctx) },
      }),
    ),
  );
}

/** Ponowne otwarcie celu — wyniki "z danych" znow licza sie na zywo. */
export async function unfreezeKeyResults(objectiveId: string): Promise<void> {
  await prisma.keyResult.updateMany({
    where: { objectiveId, kind: "METRIC" },
    data: { currentValue: null },
  });
}
