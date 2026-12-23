import { z } from "zod";
import { withAuth, parseBody, ok, fail } from "@/server/api";
import { audit } from "@/server/services/audit";
import {
  confirmTwoFactorSetup,
  disableTwoFactor,
  regenerateRecoveryCodes,
  startTwoFactorSetup,
  twoFactorStatus,
  verifySecondFactor,
} from "@/server/services/twoFactor";
import { checkLoginRateLimit, clientIp, recordLoginAttempt } from "@/server/services/loginGuard";

/**
 * Weryfikacja dwuetapowa wlasnego konta. Kazdy zmienia tylko swoja — konto
 * innej osoby resetuje Administrator (`/api/admin/users/[id]/two-factor`).
 *
 * Wylaczenie i nowe kody zapasowe wymagaja aktualnego kodu: sama sesja (np. na
 * pozostawionym bez opieki komputerze) nie wystarcza, zeby zdjac zabezpieczenie.
 */

const actionSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("start") }),
  z.object({ action: z.literal("confirm"), code: z.string().trim().min(1).max(20) }),
  z.object({ action: z.literal("recovery-codes"), code: z.string().trim().min(1).max(20) }),
]);

const disableSchema = z.object({ code: z.string().trim().min(1).max(20) });

export const GET = withAuth("dashboard", async (user) => ok(await twoFactorStatus(user.id)));

export const POST = withAuth("dashboard", async (user, req) => {
  const body = await parseBody(req, actionSchema);

  if (body.action === "start") {
    const result = await startTwoFactorSetup(user.id, user.email);
    if ("error" in result) return fail(409, result.error);
    await audit(user.id, "TWO_FACTOR_SETUP_STARTED", "user", user.id);
    return ok(result);
  }

  if (body.action === "confirm") {
    const result = await confirmTwoFactorSetup(user.id, body.code);
    if ("error" in result) return fail(422, result.error);
    await audit(user.id, "TWO_FACTOR_ENABLED", "user", user.id);
    return ok(result);
  }

  // Nowe kody zapasowe — stare przestaja dzialac.
  const check = await checkCode(user.id, user.email, req, body.code);
  if (check) return check;
  const recoveryCodes = await regenerateRecoveryCodes(user.id);
  await audit(user.id, "TWO_FACTOR_RECOVERY_REGENERATED", "user", user.id);
  return ok({ recoveryCodes });
});

export const DELETE = withAuth("dashboard", async (user, req) => {
  const { code } = await parseBody(req, disableSchema);
  const check = await checkCode(user.id, user.email, req, code);
  if (check) return check;
  await disableTwoFactor(user.id);
  await audit(user.id, "TWO_FACTOR_DISABLED", "user", user.id);
  return ok({ enabled: false });
});

/** Kod z aplikacji albo zapasowy; zle kody licza sie do tego samego limitu co logowanie. */
async function checkCode(userId: string, email: string, req: Request, code: string) {
  const ip = clientIp(req.headers);
  if (!(await checkLoginRateLimit(email, ip))) {
    return fail(429, "Za dużo nieudanych prób. Spróbuj za kwadrans.");
  }
  const result = await verifySecondFactor(userId, code);
  if (!result.ok) {
    await recordLoginAttempt(email, ip, false);
    return fail(422, "Kod się nie zgadza.");
  }
  return null;
}
