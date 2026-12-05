import { withAuth, ok, fail } from "@/server/api";
import { createBackup, listBackups, listDailyBackups } from "@/server/services/backup";
import { isAdmin } from "@/lib/rbac";
import { audit } from "@/server/services/audit";

export const GET = withAuth("admin", async (user) => {
  if (!isAdmin(user.role)) return fail(403, "Kopie zapasowe prowadzi Administrator");
  const [backups, daily] = await Promise.all([listBackups(), listDailyBackups()]);
  return ok({ backups, daily });
});

/**
 * Tworzy kopie i **oddaje ja do pobrania**. Na Renderze dysk jest efemeryczny,
 * wiec kopia, ktora zostaje tylko na serwerze, znika przy nastepnym wdrozeniu.
 */
export const POST = withAuth("admin", async (user) => {
  if (!isAdmin(user.role)) return fail(403, "Kopie zapasowe prowadzi Administrator");

  const backup = await createBackup("reczna");
  await audit(user.id, "BACKUP", "database", null, {
    name: backup.name,
    bytes: Buffer.byteLength(backup.content),
    persisted: backup.persisted,
  });

  return new Response(backup.content, {
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Content-Disposition": `attachment; filename="${backup.name}"`,
      "X-Backup-Persisted": String(backup.persisted),
      "Cache-Control": "no-store",
    },
  });
});
