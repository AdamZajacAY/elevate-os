import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { ok, fail } from "@/server/api";
import { audit } from "@/server/services/audit";
import {
  appUrl,
  canSendMagicLink,
  issueAuthToken,
  safeCallbackPath,
  TOKEN_TTL_MINUTES,
} from "@/server/services/authTokens";
import { buildMagicLinkEmail, emailConfigured, sendEmail } from "@/server/services/email";

const schema = z.object({
  email: z.string().trim().toLowerCase().email().max(200),
  callbackUrl: z.string().max(300).optional(),
});

/**
 * Prosba o link do logowania — trasa publiczna (poza middleware, pod /api/auth).
 *
 * Odpowiedz jest zawsze ta sama, niezaleznie od tego, czy konto istnieje, jest
 * aktywne albo trafilo na limit — inaczej formularz bylby wyrocznia mowiaca,
 * kto ma konto w systemie. Rozroznienie zostaje w logu serwera i dzienniku audytu.
 */
export async function POST(req: Request) {
  if (!emailConfigured()) return fail(404, "Logowanie linkiem jest wyłączone na tym wdrożeniu");

  const parsed = schema.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) return fail(422, "Podaj poprawny adres e-mail");
  const { email, callbackUrl } = parsed.data;

  const user = await prisma.user.findUnique({
    where: { email },
    select: { id: true, fullName: true, isActive: true, anonymizedAt: true },
  });

  if (user && user.isActive && !user.anonymizedAt) {
    if (await canSendMagicLink(user.id)) {
      const { token } = await issueAuthToken({ userId: user.id, purpose: "MAGIC_LINK" });
      const url = new URL(`${appUrl()}/login/link`);
      url.searchParams.set("token", token);
      const next = safeCallbackPath(callbackUrl);
      if (next) url.searchParams.set("next", next);

      const result = await sendEmail({
        to: email,
        ...buildMagicLinkEmail({
          fullName: user.fullName,
          link: url.toString(),
          minutes: TOKEN_TTL_MINUTES.MAGIC_LINK,
        }),
      });
      await audit(null, "MAGIC_LINK_SENT", "user", user.id, { sent: result.sent });
    } else {
      console.info("[magic-link] limit wysyłek dla konta — link nie został wysłany");
    }
  }

  return ok({ ok: true });
}
