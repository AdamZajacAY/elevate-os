import { prisma } from "@/lib/prisma";
import type { Role } from "@/lib/domain";
import { canViewProject, canViewTask } from "@/server/access";

/**
 * Komentarze i notatki naleza do zadania albo do projektu. Ten modul rozwiazuje
 * "do czego" i "kto to widzi" w jednym miejscu, zeby trasy komentarzy i notatek
 * nie mialy dwoch wersji tej samej reguly.
 */

export type DiscussionTarget = {
  kind: "task" | "project";
  id: string;
  code: string;
  title: string;
};

type Viewer = { id: string; role: Role };

/** Pola notatki oddawane do przegladarki — autor i ostatni edytujacy bez e-maili. */
export const NOTE_SELECT = {
  id: true,
  title: true,
  body: true,
  isPinned: true,
  createdAt: true,
  editedAt: true,
  author: { select: { id: true, fullName: true } },
  editedBy: { select: { id: true, fullName: true } },
} as const;

/** Kolejnosc notatek: przypiete na gorze, potem najnowsze. */
export const NOTE_ORDER = [{ isPinned: "desc" as const }, { createdAt: "desc" as const }];

/**
 * Zadanie albo projekt wpisu — `null`, gdy nie istnieje albo uzytkownik go nie widzi.
 * Obie sytuacje koncza sie tym samym 404, zeby id z cudzego projektu nie zdradzalo,
 * ze taki rekord jest.
 */
export async function resolveTarget(
  user: Viewer,
  ref: { taskId?: string | null; projectId?: string | null },
): Promise<DiscussionTarget | null> {
  if (ref.taskId) {
    const task = await prisma.task.findUnique({
      where: { id: ref.taskId },
      select: { id: true, code: true, title: true },
    });
    if (!task || !(await canViewTask(user.id, user.role, task.id))) return null;
    return { kind: "task", ...task };
  }
  if (ref.projectId) {
    const project = await prisma.project.findUnique({
      where: { id: ref.projectId },
      select: { id: true, code: true, name: true },
    });
    if (!project || !(await canViewProject(user.id, user.role, project.id))) return null;
    return { kind: "project", id: project.id, code: project.code, title: project.name };
  }
  return null;
}

export function targetNotFound(ref: { taskId?: string | null }): string {
  return ref.taskId ? "Zadanie nie istnieje" : "Projekt nie istnieje";
}

/** Adres, pod ktorym widac rozmowe — link w powiadomieniu o wzmiance. */
export function targetLink(target: DiscussionTarget): string {
  return target.kind === "task" ? `/tasks/${target.id}` : `/projects/${target.id}#komentarze`;
}

function canView(user: Viewer, target: DiscussionTarget): Promise<boolean> {
  return target.kind === "task"
    ? canViewTask(user.id, user.role, target.id)
    : canViewProject(user.id, user.role, target.id);
}

/**
 * Aktywne osoby, ktore widza zadanie albo projekt — lista do "@ Wspomnij".
 * Zespol liczy kilkanascie osob, wiec sprawdzenie kazdej po kolei jest tanie,
 * a regula widocznosci zostaje jedna (`access.ts`).
 */
export async function mentionCandidates(
  target: DiscussionTarget,
): Promise<{ id: string; fullName: string }[]> {
  const users = await prisma.user.findMany({
    where: { isActive: true },
    select: { id: true, fullName: true, role: true },
    orderBy: { fullName: "asc" },
  });
  const visible = await Promise.all(users.map((u) => canView({ id: u.id, role: u.role as Role }, target)));
  return users.filter((_, i) => visible[i]).map(({ id, fullName }) => ({ id, fullName }));
}

/**
 * Wzmianki tylko do osob, ktore widza zadanie lub projekt. Inaczej powiadomienie
 * nioslo fragment rozmowy komus spoza projektu, a jego link konczyl sie 404.
 */
export async function visibleMentions(
  ids: string[],
  target: DiscussionTarget,
  authorId: string,
): Promise<string[]> {
  const unique = [...new Set(ids)].filter((id) => id !== authorId);
  if (unique.length === 0) return [];
  const users = await prisma.user.findMany({
    where: { id: { in: unique }, isActive: true },
    select: { id: true, role: true },
  });
  const visible = await Promise.all(users.map((u) => canView({ id: u.id, role: u.role as Role }, target)));
  return users.filter((_, i) => visible[i]).map((u) => u.id);
}
