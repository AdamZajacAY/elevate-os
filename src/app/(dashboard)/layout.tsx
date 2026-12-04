import { prisma } from "@/lib/prisma";
import { requireUser } from "@/server/session";
import { Sidebar } from "@/components/Sidebar";
import { ThemeScript } from "@/components/ThemeScript";

export default async function DashboardLayout({ children }: { children: React.ReactNode }) {
  const user = await requireUser();
  const unreadCount = await prisma.notification.count({
    where: { userId: user.id, readAt: null },
  });

  return (
    // Menu przyklejone do lewej krawedzi ekranu, tresc wysrodkowana w reszcie —
    // przy granatowym menu wysrodkowany kontener zostawial jasny pas po jego lewej.
    <div className="flex min-h-screen bg-bg">
      <ThemeScript theme={user.theme} />
      <Sidebar
        user={{ fullName: user.fullName, role: user.role, email: user.email, theme: user.theme }}
        unreadCount={unreadCount}
      />
      <main className="min-w-0 flex-1">
        <div className="mx-auto max-w-[1252px] px-6 py-7 lg:px-10">{children}</div>
      </main>
    </div>
  );
}
