import type { Role } from "@/lib/domain";

/**
 * Uprawnienia ELEVATE OS (spec 06). Egzekwowane po stronie serwera —
 * interfejs jedynie ukrywa to, czego dana rola i tak by nie zapisala.
 */

export const MODULES = [
  "dashboard",
  "projects",
  "tasks",
  "gantt",
  "crm",
  "kpi",
  "finances",
  "experts",
  "improvements",
  "admin",
] as const;
export type ModuleKey = (typeof MODULES)[number];

const READ_ACCESS: Record<ModuleKey, Role[]> = {
  dashboard: ["ADMIN", "PARTNER", "CONSULTANT"],
  projects: ["ADMIN", "PARTNER", "CONSULTANT"],
  tasks: ["ADMIN", "PARTNER", "CONSULTANT"],
  gantt: ["ADMIN", "PARTNER", "CONSULTANT"],
  // Konsultant prowadzi w CRM wylacznie swoich klientow i swoje szanse —
  // zakres zaweza `clientScopeWhere` / `opportunityScopeWhere` ponizej.
  crm: ["ADMIN", "PARTNER", "CONSULTANT"],
  // Cele i KPI pokazuja wartosci sprzedazy, marze i LTV — te same role co Finanse.
  // Otwarcie modulu dla konsultanta wymagaloby redakcji wskaznikow pienieznych.
  kpi: ["ADMIN", "PARTNER"],
  finances: ["ADMIN", "PARTNER"],
  experts: ["ADMIN", "PARTNER", "CONSULTANT"],
  improvements: ["ADMIN", "PARTNER", "CONSULTANT"],
  admin: ["ADMIN"],
};

/** Odczyt modulu. */
export function canRead(role: Role, module: ModuleKey): boolean {
  return READ_ACCESS[module].includes(role);
}

/**
 * Wglad w pola finansowe: budzet, przychod, stawka godzinowa, wycena podwykonawcy.
 * Konsultant widzi swoj postep operacyjny, nigdy marze projektu (spec 04).
 */
export function canSeeFinancials(role: Role): boolean {
  return role === "ADMIN" || role === "PARTNER";
}

/** Zarzadzanie platforma: konta, role, slowniki, kopie zapasowe. */
export function isAdmin(role: Role): boolean {
  return role === "ADMIN";
}

// ── CRM: zakres konsultanta ─────────────────────────────────────────────────

/**
 * Pelny CRM — cala kartoteka i caly pipeline. Konsultant ma CRM zawezony do
 * swojej sprzedazy: klientow, ktorych jest opiekunem, i szans, ktore prowadzi.
 */
export function hasFullCrm(role: Role): boolean {
  return role === "ADMIN" || role === "PARTNER";
}

/**
 * Klienci w zakresie roli. Konsultant widzi klientow, ktorych jest opiekunem,
 * oraz tych, u ktorych prowadzi szanse — bez tego szansa przydzielona mu przez
 * Partnera przy cudzym kliencie prowadzilaby do karty, ktorej nie moze otworzyc.
 */
export function clientScopeWhere(role: Role, userId: string) {
  if (hasFullCrm(role)) return {};
  return { OR: [{ ownerId: userId }, { opportunities: { some: { ownerId: userId } } }] };
}

/** Szanse w zakresie roli: konsultant — swoje i wszystkie przy swoich klientach. */
export function opportunityScopeWhere(role: Role, userId: string) {
  if (hasFullCrm(role)) return {};
  return { OR: [{ ownerId: userId }, { client: { ownerId: userId } }] };
}

/**
 * Edycja klienta: dane, kontakty, zadania ogolne przy kliencie. Konsultant —
 * tylko jako opiekun. Klient widoczny przez sama szanse zostaje do odczytu.
 */
export function canManageClient(
  role: Role,
  userId: string,
  client: { ownerId: string | null },
): boolean {
  return hasFullCrm(role) || (client.ownerId !== null && client.ownerId === userId);
}

/**
 * Prowadzenie szansy: etap, edycja, rozstrzygniecie, zadania. Konsultant —
 * gdy prowadzi szanse albo jest opiekunem klienta. Ta sama regula co zakres,
 * wiec konsultant prowadzi kazda szanse, ktora widzi.
 */
export function canManageOpportunity(
  role: Role,
  userId: string,
  opportunity: { ownerId: string | null; client: { ownerId: string | null } },
): boolean {
  return (
    hasFullCrm(role) ||
    opportunity.ownerId === userId ||
    (opportunity.client.ownerId !== null && opportunity.client.ownerId === userId)
  );
}

/**
 * Wartosc szansy. Role finansowe widza kazda; konsultant — szanse, ktore prowadzi,
 * bo bez wyceny nie poprowadzi oferty. Budzety, marze i wartosci projektow
 * zostaja przed nim zredagowane jak dotad.
 */
export function canSeeOpportunityValue(
  role: Role,
  userId: string,
  opportunity: { ownerId: string | null; client: { ownerId: string | null } },
): boolean {
  return canSeeFinancials(role) || canManageOpportunity(role, userId, opportunity);
}

/**
 * Wskazanie opiekuna klienta albo szansy innego niz siebie. Konsultant zaklada
 * klientow i szanse na siebie — przekazanie komus to decyzja Partnera albo
 * Administratora (inaczej konsultant moglby tez "przejac" cudza szanse).
 */
export function canAssignCrmOwner(role: Role): boolean {
  return hasFullCrm(role);
}

/**
 * Status umowy i NDA klienta potwierdza osoba, ktora prowadzi relacje — opiekun
 * klienta — albo Administrator. Pozostali z dostepem do CRM widza go tylko do odczytu.
 */
export function canEditClientAgreements(
  role: Role,
  userId: string,
  clientOwnerId: string | null,
): boolean {
  return isAdmin(role) || (clientOwnerId !== null && clientOwnerId === userId);
}

/**
 * Zapis na karcie projektu. Partner ma pelny odczyt portfela, ale zapis
 * tylko na projektach, ktorych jest opiekunem (spec 06).
 */
export function canWriteProject(
  role: Role,
  userId: string,
  project: { ownerId: string | null },
): boolean {
  if (role === "ADMIN") return true;
  return project.ownerId === userId;
}

/**
 * Widocznosc projektu. Konsultant widzi projekty, w ktorych jest opiekunem
 * albo ma przypisane zadanie — zawezanie realizuje `projectScopeWhere`.
 */
export function canReadAllProjects(role: Role): boolean {
  return role === "ADMIN" || role === "PARTNER";
}

/**
 * Fragment `where` Prismy zawezajacy projekty do zakresu roli.
 * Zwraca `{}` dla rol z pelnym odczytem portfela.
 *
 * Cztery drogi do projektu: opiekun, wykonawca zadania, wspolpracownik zadania
 * i **czlonek zespolu**. Ta ostatnia jest istotna: bez niej dodanie kogos do
 * skladu nie dawaloby mu dostepu, dopoki nie dostal pierwszego zadania — a wtedy
 * caly sklad zespolu bylby tylko ozdoba. Wspolpracownik ma ten sam zakres co
 * wykonawca — pracuje przy zadaniu, wiec potrzebuje kontekstu projektu.
 */
export function projectScopeWhere(role: Role, userId: string) {
  if (canReadAllProjects(role)) return {};
  return {
    OR: [
      { ownerId: userId },
      { tasks: { some: { assigneeId: userId } } },
      { tasks: { some: { collaborators: { some: { userId } } } } },
      { members: { some: { userId, leftAt: null } } },
    ],
  };
}

/**
 * Fragment `where` zawezajacy zadania do zakresu roli. Zadanie ma projekt albo
 * klienta z CRM (spec CRM: zadania sprzedazowe), wiec zakres projektu nie wystarcza.
 * Zadanie CRM konsultant widzi jako wykonawca albo wspolpracownik oraz wszystkie
 * przy swoich klientach i szansach — prowadzi te sprzedaz, wiec widzi cala jej prace.
 */
export function taskScopeWhere(role: Role, userId: string) {
  if (canReadAllProjects(role)) return {};
  return {
    OR: [
      { assigneeId: userId },
      { collaborators: { some: { userId } } },
      { project: projectScopeWhere(role, userId) },
      { projectId: null, client: { ownerId: userId } },
      { projectId: null, opportunity: { ownerId: userId } },
    ],
  };
}

/** Zadanie sprzedazowe (CRM) — bez projektu, przypiete do klienta. */
export function isCrmTask(task: { projectId: string | null }): boolean {
  return task.projectId === null;
}
