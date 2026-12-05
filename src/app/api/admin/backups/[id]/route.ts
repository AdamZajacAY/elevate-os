import { withAuth, fail } from "@/server/api";
import { readDailyBackup } from "@/server/services/backup";
import { isAdmin } from "@/lib/rbac";
import { audit } from "@/server/services/audit";

type Ctx = { params: Promise<{ id: string }> };

/** Pobranie kopii dziennej — rozpakowany JSON, ten sam format co kopia reczna. */
export const GET = withAuth<Ctx>("admin", async (user, _req, ctx) => {
  if (!isAdmin(user.role)) return fail(403, "Kopie zapasowe prowadzi Administrator");
  const { id } = await ctx.params;

  const backup = await readDailyBackup(id);
  if (!backup) return fail(404, "Kopia nie istnieje — mogła już wypaść z 14 dni");

  // Kopia to wszystkie dane firmy — kazde pobranie zostawia slad.
  await audit(user.id, "BACKUP_DOWNLOAD", "database", id, {
    name: backup.fileName,
    bytes: backup.content.length,
  });

  return new Response(new Uint8Array(backup.content), {
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Content-Disposition": `attachment; filename="${backup.fileName}"`,
      "Cache-Control": "no-store",
    },
  });
});
