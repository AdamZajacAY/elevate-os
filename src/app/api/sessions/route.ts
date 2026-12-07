import { withAuth, ok } from "@/server/api";
import { revokeSessions } from "@/server/session";
import { audit } from "@/server/services/audit";

/**
 * "Wyloguj na wszystkich urzadzeniach" — np. po zalogowaniu na cudzym komputerze
 * albo przy podejrzeniu, ze ktos przejal sesje. Obejmuje takze biezaca sesje.
 */
export const DELETE = withAuth("dashboard", async (user) => {
  await revokeSessions(user.id);
  await audit(user.id, "REVOKE_SESSIONS", "user", user.id);
  return ok({ revoked: true });
});
