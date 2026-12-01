import { prisma } from "@/lib/prisma";
import type { Role } from "@/lib/domain";
import { canReadAllProjects, isAdmin, projectScopeWhere, taskScopeWhere } from "@/lib/rbac";

/**
 * Sprawdzenia dostepu do konkretnego rekordu.
 *
 * `rbac.ts` odpowiada na pytanie "czy ta rola widzi ten modul"; ten plik na
 * pytanie "czy ten uzytkownik widzi ten rekord". Rozdzielenie jest celowe:
 * sama zgoda na modul nie wystarcza, bo modul `projects` czyta kazda rola,
 * a zakres projektow konsultanta jest wezszy niz caly portfel.
 *
 * Kazda trasa API operujaca na id przekazanym przez klienta musi przejsc przez
 * jedna z tych funkcji — inaczej id z cudzego projektu daje dostep do danych.
 */

/** Czy uzytkownik widzi projekt: pelny odczyt portfela, opiekun albo wykonawca zadania. */
export async function canViewProject(
  userId: string,
  role: Role,
  projectId: string,
): Promise<boolean> {
  // Regula widocznosci zyje w jednym miejscu — `projectScopeWhere` zwraca `{}`
  // dla rol z pelnym odczytem portfela, wiec nie trzeba osobnej galezi.
  const hit = await prisma.project.findFirst({
    where: { id: projectId, ...projectScopeWhere(role, userId) },
    select: { id: true },
  });
  return !!hit;
}

/**
 * Czy uzytkownik moze zakladac i edytowac zadania w projekcie.
 * Szerzej niz `canWriteProjectById`: wykonawca prowadzi swoje zadania,
 * ale nie zaklada ich w cudzych projektach.
 */
export async function canManageTasksIn(
  userId: string,
  role: Role,
  projectId: string,
): Promise<boolean> {
  return canViewProject(userId, role, projectId);
}

/**
 * Czy uzytkownik widzi zadanie — przez projekt, przypisanie albo wspolprace.
 * Ta sama regula co lista zadan (`taskScopeWhere`), zeby zadanie widoczne na
 * tablicy nie konczylo sie 404 po kliknieciu.
 */
export async function canViewTask(userId: string, role: Role, taskId: string): Promise<boolean> {
  const hit = await prisma.task.findFirst({
    where: { id: taskId, ...taskScopeWhere(role, userId) },
    select: { id: true },
  });
  return !!hit;
}

/** Pola zadania potrzebne do `taskPermissions` — do wpiecia w `select`/`include`. */
export const TASK_ACCESS_SELECT = {
  id: true,
  code: true,
  title: true,
  kind: true,
  projectId: true,
  clientId: true,
  assigneeId: true,
  createdById: true,
  completedAt: true,
  project: { select: { ownerId: true } },
  collaborators: { select: { userId: true } },
} as const;

type TaskAccessFields = {
  projectId: string | null;
  assigneeId: string | null;
  createdById: string | null;
  project: { ownerId: string | null } | null;
  collaborators: { userId: string }[];
};

/**
 * Co uzytkownik moze zrobic z zadaniem, ktore juz widzi. Jedno miejsce dla
 * API i interfejsu — przycisk pokazany na ekranie ma te sama regule co trasa.
 *
 *  - zapis (tresc, status, termin): pelny odczyt portfela, wykonawca,
 *    wspolpracownik, autor, opiekun projektu;
 *  - zmiana wykonawcy: w zadaniu sprzedazowym (CRM) wylacznie Administrator —
 *    zadanie trafia automatycznie do opiekuna klienta/szansy albo autora,
 *    a przesuniecie odpowiedzialnosci to decyzja administracyjna. W zadaniu
 *    projektowym bez zmian: kto prowadzi projekt albo zadanie;
 *  - wspolpracownicy: kto odpowiada za zadanie albo je zlecil — dolozenie
 *    pomocy nie zdejmuje odpowiedzialnosci z wykonawcy;
 *  - usuniecie: Administrator, opiekun projektu, a w CRM autor zadania.
 */
export function taskPermissions(userId: string, role: Role, task: TaskAccessFields) {
  const all = canReadAllProjects(role);
  const isAssignee = task.assigneeId === userId;
  const isCollaborator = task.collaborators.some((c) => c.userId === userId);
  const isCreator = task.createdById !== null && task.createdById === userId;
  const isProjectOwner = !!task.project && task.project.ownerId === userId;
  const crm = task.projectId === null;

  return {
    canWrite: all || isAssignee || isCollaborator || isCreator || isProjectOwner,
    canReassign: crm ? isAdmin(role) : all || isAssignee || isProjectOwner,
    canManageCollaborators: all || isAssignee || isCreator || isProjectOwner,
    canDelete: isAdmin(role) || (crm ? isCreator : isProjectOwner),
  };
}

export type TaskPermissions = ReturnType<typeof taskPermissions>;

/** Czy uzytkownik widzi klienta — CRM jest modulem ADMIN/PARTNER, wiec sama rola decyduje. */
export async function canViewClient(role: Role, clientId: string): Promise<boolean> {
  if (!canReadAllProjects(role)) return false;
  const client = await prisma.client.findUnique({ where: { id: clientId }, select: { id: true } });
  return !!client;
}
