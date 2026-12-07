import { cache } from "react";
import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import type { Role } from "@/lib/domain";
import { canRead, type ModuleKey } from "@/lib/rbac";

export type CurrentUser = {
  id: string;
  email: string;
  fullName: string;
  role: Role;
  theme: string;
  defaultView: string;
  urgentDays: number;
};

/**
 * `stale` — ciasteczko sesji jest, ale sesja juz nie obowiazuje (konto wylaczone,
 * zanonimizowane albo sesja sprzed zmiany hasla). Middleware na edge widzi tylko
 * podpisany token i uznaje taka osobe za zalogowana, wiec trzeba ja wylogowac,
 * a nie tylko odeslac na /login — stamtad middleware odsylal z powrotem na pulpit
 * i przegladarka krecila sie w petli przekierowan.
 */
const resolveSession = cache(async (): Promise<{ user: CurrentUser | null; stale: boolean }> => {
  const session = await auth();
  const id = session?.user?.id;
  if (!id) return { user: null, stale: false };

  const user = await prisma.user.findUnique({
    where: { id },
    select: {
      id: true,
      email: true,
      fullName: true,
      role: true,
      isActive: true,
      sessionsValidAfter: true,
      theme: true,
      defaultView: true,
      urgentDays: true,
    },
  });
  if (!user || !user.isActive) return { user: null, stale: true };

  // Sesja sprzed zmiany hasla albo "wyloguj wszedzie". Token bez `authTime` (sprzed
  // wdrozenia tego mechanizmu) traci waznosc przy pierwszym takim zdarzeniu na koncie.
  if (user.sessionsValidAfter) {
    const authTime = session.user.authTime ?? 0;
    if (authTime < user.sessionsValidAfter.getTime()) return { user: null, stale: true };
  }

  return {
    stale: false,
    user: {
      id: user.id,
      email: user.email,
      fullName: user.fullName,
      role: user.role as Role,
      theme: user.theme,
      defaultView: user.defaultView,
      urgentDays: user.urgentDays,
    },
  };
});

/**
 * Uprawnienia czytane swiezo z bazy przy kazdym zadaniu — dezaktywacja konta,
 * zmiana roli albo hasla dziala natychmiast, bez czekania na wygasniecie tokenu (spec 06).
 * Zwraca null zamiast rzucac, zeby wolajacy zdecydowal o przekierowaniu vs 401.
 */
export async function getCurrentUser(): Promise<CurrentUser | null> {
  return (await resolveSession()).user;
}

/** Wersja dla stron — przekierowuje na logowanie zamiast zwracac null. */
export async function requireUser(): Promise<CurrentUser> {
  const { user, stale } = await resolveSession();
  // Niewazna sesja idzie przez wylogowanie (kasuje ciasteczko), inaczej petla przekierowan.
  if (!user) redirect(stale ? "/login/wyloguj" : "/login");
  return user;
}

/**
 * Uniewaznia wszystkie sesje konta, takze te na innych urzadzeniach i te, z ktorej
 * przyszlo zadanie. Sesja zalogowana pozniej (np. po ustawieniu nowego hasla) jest wazna.
 */
export async function revokeSessions(userId: string): Promise<void> {
  await prisma.user.update({ where: { id: userId }, data: { sessionsValidAfter: new Date() } });
}

/** Wersja dla stron modulowych — dodatkowo sprawdza dostep do modulu. */
export async function requireModule(module: ModuleKey): Promise<CurrentUser> {
  const user = await requireUser();
  if (!canRead(user.role, module)) redirect("/dashboard?brak-dostepu=" + module);
  return user;
}
