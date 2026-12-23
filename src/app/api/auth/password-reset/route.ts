import bcrypt from "bcryptjs";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { ok, fail } from "@/server/api";
import { audit } from "@/server/services/audit";
import { consumeAuthToken, peekAuthToken, revokeAuthTokens } from "@/server/services/authTokens";
import { passwordProblem } from "@/server/services/passwordPolicy";

const schema = z.object({
  token: z.string().min(1).max(200),
  password: z.string().min(10, "Hasło ma minimum 10 znaków").max(128),
});

/**
 * Ustawienie nowego hasla z linku wystawionego przez administratora — trasa publiczna,
 * autoryzuje ja jednorazowy token. Haslo jest walidowane przed zuzyciem tokenu,
 * zeby za krotkie haslo nie "spalilo" linku.
 */
export async function POST(req: Request) {
  const parsed = schema.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) {
    return fail(422, parsed.error.issues[0]?.message ?? "Nieprawidłowe dane");
  }

  // Zasady hasla sprawdzane na podgladzie tokenu — odrzucone haslo nie zuzywa linku.
  const owner = await peekAuthToken(parsed.data.token, "PASSWORD_RESET");
  if (!owner) return fail(410, "Link wygasł albo został już użyty. Poproś administratora o nowy.");
  const weak = passwordProblem(parsed.data.password, owner.email);
  if (weak) return fail(422, weak);

  const user = await consumeAuthToken(parsed.data.token, "PASSWORD_RESET");
  if (!user) return fail(410, "Link wygasł albo został już użyty. Poproś administratora o nowy.");

  // Nowe haslo wylogowuje wszystkie dotychczasowe sesje — reset hasla to czesto
  // reakcja na podejrzenie przejecia konta, a sesja (JWT) zyje bez tego do 12 godzin.
  await prisma.user.update({
    where: { id: user.id },
    data: {
      passwordHash: await bcrypt.hash(parsed.data.password, 12),
      sessionsValidAfter: new Date(),
    },
  });
  await revokeAuthTokens(user.id, "MAGIC_LINK");
  // Nowe haslo zdejmuje blokade po nieudanych probach — inaczej osoba, ktora
  // wlasnie odzyskala dostep, czekalaby jeszcze kwadrans na pierwsze logowanie.
  await prisma.loginAttempt.deleteMany({ where: { email: user.email, success: false } });
  await audit(user.id, "PASSWORD_RESET", "user", user.id);

  return ok({ email: user.email });
}
