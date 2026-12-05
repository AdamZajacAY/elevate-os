import { prisma } from "@/lib/prisma";
import { withAuth, ok, fail } from "@/server/api";
import { audit } from "@/server/services/audit";
import { appUrl, issueAuthToken, TOKEN_TTL_MINUTES } from "@/server/services/authTokens";
import { buildPasswordResetEmail, emailConfigured, sendEmail } from "@/server/services/email";

type Ctx = { params: Promise<{ id: string }> };

/**
 * Link do ustawienia nowego hasla, wystawiany przez administratora.
 *
 * Z dzialajaca poczta link idzie mailem i nie wraca w odpowiedzi. Bez poczty (albo gdy
 * dostawca odrzuci wiadomosc) link wraca do administratora, ktory przekazuje go sam.
 * To nie poszerza jego uprawnien — i tak moze ustawic haslo recznie.
 */
export const POST = withAuth<Ctx>("admin", async (user, _req, ctx) => {
  const { id } = await ctx.params;
  const target = await prisma.user.findUnique({
    where: { id },
    select: { id: true, email: true, fullName: true, isActive: true, anonymizedAt: true },
  });
  if (!target || target.anonymizedAt) return fail(404, "Konto nie istnieje");
  if (!target.isActive) return fail(409, "Konto jest nieaktywne — najpierw je aktywuj");

  const { token, expiresAt } = await issueAuthToken({
    userId: target.id,
    purpose: "PASSWORD_RESET",
    createdById: user.id,
  });
  const url = new URL(`${appUrl()}/login/haslo`);
  url.searchParams.set("token", token);
  const link = url.toString();

  const result = emailConfigured()
    ? await sendEmail({
        to: target.email,
        ...buildPasswordResetEmail({
          fullName: target.fullName,
          link,
          hours: TOKEN_TTL_MINUTES.PASSWORD_RESET / 60,
        }),
      })
    : { sent: false, reason: "not-configured" };

  await audit(user.id, "PASSWORD_LINK", "user", target.id, { sent: result.sent });

  return ok({
    sent: result.sent,
    email: target.email,
    expiresAt: expiresAt.toISOString(),
    ...(result.sent ? {} : { link, reason: result.reason }),
  });
});
