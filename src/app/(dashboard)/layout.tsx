import { after } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireUser } from "@/server/session";
import { Sidebar } from "@/components/Sidebar";
import { GlobalSearch } from "@/components/GlobalSearch";
import { ThemeScript } from "@/components/ThemeScript";
import { topUpRecurringTasks } from "@/server/services/taskSeries";
import { ensureDailyBackup } from "@/server/services/backup";
import { ensureDailyRetention } from "@/server/services/gdpr";

export default async function DashboardLayout({ children }: { children: React.ReactNode }) {
  const user = await requireUser();
  const unreadCount = await prisma.notification.count({
    where: { userId: user.id, readAt: null },
  });
  // Kolejne wystapienia zadan cyklicznych — po odpowiedzi, zeby nie spowalniac strony.
  // Plan darmowy nie ma crona, wiec zwykly ruch w aplikacji jest tu harmonogramem.
  after(() => topUpRecurringTasks().catch((err) => console.error("[serie] uzupelnienie nieudane", err)));
  // Kopia dzienna przy pierwszym ruchu dnia — tez po odpowiedzi.
  after(() => ensureDailyBackup().catch((err) => console.error("[backup] kopia dzienna nieudana", err)));
  // Sprzatanie retencyjne (RODO) raz dziennie — plan free nie ma crona, ruch jest harmonogramem.
  after(() => ensureDailyRetention().catch((err) => console.error("[rodo] sprzątanie nieudane", err)));

  return (
    // Menu przyklejone do lewej krawedzi ekranu, tresc wysrodkowana w reszcie —
    // przy granatowym menu wysrodkowany kontener zostawial jasny pas po jego lewej.
    // Na telefonie kolumna (pasek mobilny nad trescia), od md wiersz (menu boczne obok).
    <div className="flex min-h-screen flex-col bg-bg md:flex-row">
      <ThemeScript theme={user.theme} />
      <Sidebar
        user={{ fullName: user.fullName, role: user.role, email: user.email, theme: user.theme }}
        unreadCount={unreadCount}
      />
      <GlobalSearch />
      <main className="min-w-0 flex-1">
        <div className="mx-auto max-w-[1252px] px-6 py-7 lg:px-10">{children}</div>
      </main>
    </div>
  );
}
