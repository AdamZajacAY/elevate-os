import { prisma } from "@/lib/prisma";
import { requireModule } from "@/server/session";
import { AdminClient } from "@/components/admin/AdminClient";
import { listBackups, listDailyBackups } from "@/server/services/backup";
import { emailConfigured } from "@/server/services/email";

export const metadata = { title: "Administracja — ELEVATE OS" };
export const dynamic = "force-dynamic";

export default async function AdminPage() {
  const user = await requireModule("admin");

  const [users, labels, auditLog, backups, dailyBackups, clients, contacts, experts, gdprRequests] =
    await Promise.all([
    prisma.user.findMany({
      select: {
        id: true,
        email: true,
        fullName: true,
        role: true,
        isActive: true,
        anonymizedAt: true,
        position: true,
        fte: true,
        hourlyRate: true,
        lastLoginAt: true,
        totpEnabledAt: true,
        _count: { select: { ownedProjects: true, tasks: true } },
      },
      orderBy: [{ isActive: "desc" }, { fullName: "asc" }],
    }),
    prisma.configLabel.findMany({ orderBy: [{ kind: "asc" }, { position: "asc" }] }),
    prisma.auditLog.findMany({
      include: { user: { select: { fullName: true } } },
      orderBy: { createdAt: "desc" },
      take: 30,
    }),
    listBackups(),
    listDailyBackups(),
    prisma.client.findMany({
      select: { id: true, name: true, anonymizedAt: true },
      orderBy: { name: "asc" },
    }),
    // Osoby kontaktowe i eksperci — zadania RODO jednej osoby, bez ruszania calej firmy.
    prisma.clientContact.findMany({
      select: { id: true, fullName: true, anonymizedAt: true, client: { select: { name: true } } },
      orderBy: { fullName: "asc" },
    }),
    prisma.externalExpert.findMany({
      select: { id: true, fullName: true, company: true, anonymizedAt: true },
      orderBy: { fullName: "asc" },
    }),
    prisma.gdprRequest.findMany({ orderBy: { createdAt: "desc" }, take: 50 }),
  ]);

  return (
    <AdminClient
      currentUserId={user.id}
      emailEnabled={emailConfigured()}
      users={users.map((u) => ({
        id: u.id,
        email: u.email,
        fullName: u.fullName,
        role: u.role,
        isActive: u.isActive,
        anonymized: !!u.anonymizedAt,
        position: u.position,
        fte: u.fte,
        hourlyRate: u.hourlyRate,
        lastLoginAt: u.lastLoginAt ? u.lastLoginAt.toISOString() : null,
        twoFactor: !!u.totpEnabledAt,
        ownedProjects: u._count.ownedProjects,
        tasks: u._count.tasks,
      }))}
      labels={labels}
      backups={backups}
      dailyBackups={dailyBackups}
      gdprClients={clients.map((c) => ({
        id: c.id,
        label: c.name,
        anonymized: !!c.anonymizedAt,
      }))}
      gdprContacts={contacts.map((c) => ({
        id: c.id,
        label: `${c.fullName} — ${c.client.name}`,
        anonymized: !!c.anonymizedAt,
      }))}
      gdprExperts={experts.map((e) => ({
        id: e.id,
        label: e.company ? `${e.fullName} — ${e.company}` : e.fullName,
        anonymized: !!e.anonymizedAt,
      }))}
      gdprRequests={gdprRequests.map((r) => ({
        id: r.id,
        kind: r.kind,
        subjectType: r.subjectType,
        subjectId: r.subjectId,
        subjectLabel: r.subjectLabel,
        status: r.status,
        note: r.note,
        createdAt: r.createdAt.toISOString(),
      }))}
      auditLog={auditLog.map((a) => ({
        id: a.id,
        action: a.action,
        entity: a.entity,
        entityId: a.entityId,
        userName: a.user?.fullName ?? "system",
        createdAt: a.createdAt.toISOString(),
      }))}
    />
  );
}
