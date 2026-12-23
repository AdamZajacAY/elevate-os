import NextAuth, { CredentialsSignin } from "next-auth";
import Credentials from "next-auth/providers/credentials";
import Google from "next-auth/providers/google";
import bcrypt from "bcryptjs";
import { prisma } from "@/lib/prisma";
import { authConfig } from "@/lib/auth.config";
import { checkLoginRateLimit, recordLoginAttempt, clientIp } from "@/server/services/loginGuard";
import { audit } from "@/server/services/audit";
import { consumeAuthToken, peekAuthToken } from "@/server/services/authTokens";
import { emailConfigured } from "@/server/services/email";
import { hasTwoFactor, verifySecondFactor } from "@/server/services/twoFactor";
import { publishedPasswordBlocked } from "@/server/services/passwordPolicy";

/**
 * Drugi krok logowania. Kod bledu trafia do przegladarki (`res.code` z `signIn`),
 * wiec formularz wie, ze ma poprosic o kod z aplikacji. Pada dopiero po poprawnym
 * hasle albo waznym linku — nie mowi nic komus, kto zgaduje hasla.
 */
class SecondFactorRequired extends CredentialsSignin {
  code = "2fa_required";
}
class SecondFactorInvalid extends CredentialsSignin {
  code = "2fa_invalid";
}

/**
 * Wspolny dla hasla i linku z e-maila: konto z weryfikacja dwuetapowa wymaga kodu
 * z aplikacji albo kodu zapasowego. Nieudany kod liczy sie do limitu prob logowania
 * jak zle haslo — bez tego 6 cyfr daloby sie zgadywac bez konca.
 */
async function requireSecondFactor(
  userId: string,
  email: string,
  ip: string,
  code: string,
): Promise<void> {
  if (!(await hasTwoFactor(userId))) return;
  if (!code) throw new SecondFactorRequired();
  if (!(await checkLoginRateLimit(email, ip))) throw new SecondFactorInvalid();
  const result = await verifySecondFactor(userId, code);
  if (!result.ok) {
    await recordLoginAttempt(email, ip, false);
    await audit(userId, "LOGIN_2FA_FAILED", "user", userId);
    throw new SecondFactorInvalid();
  }
  await audit(userId, "LOGIN_2FA", "user", userId, {
    method: result.method,
    ...(result.method === "recovery" ? { recoveryCodesLeft: result.recoveryCodesLeft } : {}),
  });
}

/**
 * Skrot bcrypt (koszt 12) do porownania, gdy konta nie ma. Bez tego odpowiedz dla
 * nieistniejacego adresu przychodzila o ~250 ms szybciej niz dla istniejacego,
 * a roznica czasu mowila, kto ma konto w systemie.
 */
const DUMMY_HASH = "$2b$12$CwTycUXWue0Thq9StjUM0uJ8.p8b6sE6z0Ggx3uQ1r8rQyQe2Uq9a";

/**
 * Logowanie Google (spec 09) — "logowanie bez zarzadzania kolejnym haslem".
 * Provider wchodzi do konfiguracji tylko wtedy, gdy sa klucze; bez nich caly
 * mechanizm nie istnieje, zamiast wysypywac sie przy probie uzycia.
 */
export const googleEnabled = !!process.env.AUTH_GOOGLE_ID && !!process.env.AUTH_GOOGLE_SECRET;

/**
 * Logowanie linkiem z maila dziala tylko tam, gdzie dziala poczta — bez niej
 * przycisk na ekranie logowania obiecywalby maila, ktory nigdy nie przyjdzie.
 */
export const magicLinkEnabled = emailConfigured();

export const { handlers, auth, signIn, signOut } = NextAuth({
  ...authConfig,
  callbacks: {
    ...authConfig.callbacks,
    /**
     * OAuth nie zaklada kont. Zalogowac sie moze wylacznie ktos, komu
     * Administrator wczesniej utworzyl konto — inaczej kazdy adres Google
     * bylby przepustka do platformy.
     */
    async signIn({ account, profile }) {
      if (account?.provider !== "google") return true;

      const email = profile?.email?.toLowerCase();
      if (!email) return false;
      // Google potrafi zwrocic adres niezweryfikowany — przyjecie go pozwoliloby
      // wejsc na cudze konto, gdyby ktos zarejestrowal u siebie ten sam adres.
      if (profile?.email_verified === false) return false;

      // Ograniczenie do domeny Workspace. `hd` z profilu mowi, do jakiej domeny
      // nalezy konto — samo dopasowanie koncowki adresu nie wystarcza, bo alias
      // z innej domeny moze konczyc sie tak samo.
      const domain = process.env.GOOGLE_WORKSPACE_DOMAIN?.toLowerCase();
      // Google jest autorytatywny dla adresu tylko wtedy, gdy konto nalezy do
      // Workspace (`hd`). Prywatne konto Google zalozone na sluzbowy adres tez ma
      // `email_verified`, ale wlasciciel mogl dawno stracic dostep do skrzynki.
      const hdMatches =
        !!domain && (profile as { hd?: string }).hd?.toLowerCase() === domain;
      if (domain && !hdMatches && !email.endsWith(`@${domain}`)) return false;

      const user = await prisma.user.findUnique({
        where: { email },
        select: { id: true, isActive: true },
      });

      if (user) {
        if (!user.isActive) return false;
        await prisma.user.update({ where: { id: user.id }, data: { lastLoginAt: new Date() } });
        return true;
      }

      // Konto nie istnieje. Zakladamy je automatycznie WYLACZNIE dla konta z
      // Workspace firmy (potwierdzone `hd`) — bez tego byloby to zaproszenie dla
      // dowolnego adresu Google albo dla bylego pracownika z prywatnym kontem
      // Google na stary sluzbowy adres (po anonimizacji jego adresu nie ma w bazie).
      if (!hdMatches) return false;

      const created = await prisma.user.create({
        data: {
          email,
          fullName: profile?.name ?? email.split("@")[0],
          // Najnizsze uprawnienia na start — role Partner i Administrator
          // nadaje czlowiek w panelu administracyjnym.
          role: "CONSULTANT",
          isActive: true,
          lastLoginAt: new Date(),
        },
        select: { id: true },
      });
      await audit(created.id, "AUTO_PROVISION", "user", created.id, { email, domain });
      return true;
    },

    /**
     * Google zwraca wlasne `sub` jako id — podmieniamy je na id konta z naszej
     * bazy, zeby reszta aplikacji dostawala jeden spojny identyfikator.
     */
    async jwt({ token, user, account }) {
      if (account?.provider === "google" && token.email) {
        const dbUser = await prisma.user.findUnique({
          where: { email: token.email.toLowerCase() },
          select: { id: true, role: true },
        });
        if (dbUser) {
          token.uid = dbUser.id;
          token.role = dbUser.role;
          token.authTime = Date.now();
        }
        return token;
      }
      return authConfig.callbacks.jwt({ token, user });
    },
  },
  providers: [
    ...(googleEnabled
      ? [
          Google({
            clientId: process.env.AUTH_GOOGLE_ID!,
            clientSecret: process.env.AUTH_GOOGLE_SECRET!,
            // Reszta profilu Google jest odrzucana (spec 09) — bierzemy e-mail i imie.
            allowDangerousEmailAccountLinking: false,
            authorization: {
              params: {
                // `hd` podpowiada Google, zeby od razu pokazac konta z naszej domeny.
                // To wygoda, nie zabezpieczenie — domene weryfikujemy w `signIn`.
                ...(process.env.GOOGLE_WORKSPACE_DOMAIN
                  ? { hd: process.env.GOOGLE_WORKSPACE_DOMAIN }
                  : {}),
                prompt: "select_account",
              },
            },
          }),
        ]
      : []),
    /**
     * Logowanie linkiem z maila. Token przychodzi z formularza na stronie
     * /login/link (POST), nie z samego otwarcia linku — skanery poczty otwieraja
     * linki przed czlowiekiem i zuzylyby jednorazowy token.
     */
    Credentials({
      id: "magic-link",
      name: "Link z e-maila",
      credentials: { token: {}, code: {} },
      async authorize(credentials, request) {
        const token = String(credentials?.token ?? "");
        // Najpierw drugi skladnik, dopiero potem zuzycie linku — zly kod nie "pali"
        // jednorazowego linku, mozna poprawic kod i sprobowac jeszcze raz.
        const owner = await peekAuthToken(token, "MAGIC_LINK");
        if (!owner) return null;
        await requireSecondFactor(
          owner.id,
          owner.email,
          clientIp(request?.headers),
          String(credentials?.code ?? "").trim(),
        );

        const user = await consumeAuthToken(token, "MAGIC_LINK");
        if (!user) return null;

        await prisma.user.update({ where: { id: user.id }, data: { lastLoginAt: new Date() } });
        await audit(user.id, "LOGIN_MAGIC_LINK", "user", user.id);
        return { id: user.id, email: user.email, name: user.fullName, role: user.role };
      },
    }),
    Credentials({
      credentials: { email: {}, password: {}, code: {} },
      async authorize(credentials, request) {
        const email = String(credentials?.email ?? "").trim().toLowerCase();
        const password = String(credentials?.password ?? "");
        if (!email || !password) return null;

        const ip = clientIp(request?.headers);

        // Blokada logowania — limit prob w oknie czasowym per para (IP, e-mail). Spec 10.
        if (!(await checkLoginRateLimit(email, ip))) return null;

        const user = await prisma.user.findUnique({
          where: { email },
          select: { id: true, email: true, fullName: true, role: true, isActive: true, passwordHash: true },
        });
        // Porownanie skrotu zawsze, takze bez konta — rowny czas odpowiedzi.
        const hashOk = await bcrypt.compare(password, user?.passwordHash ?? DUMMY_HASH);
        const ok = !!user?.passwordHash && user.isActive && hashOk;

        if (ok && user && publishedPasswordBlocked(password)) {
          // Haslo z publicznego README — na produkcji traktowane jak zle. Wlasciciel
          // konta wchodzi linkiem z e-maila albo linkiem do hasla od Administratora.
          await recordLoginAttempt(email, ip, false);
          await audit(user.id, "LOGIN_BLOCKED_PUBLIC_PASSWORD", "user", user.id);
          return null;
        }

        if (!ok || !user) {
          await recordLoginAttempt(email, ip, false);
          return null;
        }

        // Sukces zapisujemy dopiero po drugim skladniku. Zapis po samym hasle kasowal
        // licznik nieudanych prob, a wtedy kod z aplikacji dalo sie zgadywac bez konca.
        await requireSecondFactor(user.id, email, ip, String(credentials?.code ?? "").trim());
        await recordLoginAttempt(email, ip, true);

        await prisma.user.update({
          where: { id: user.id },
          data: { lastLoginAt: new Date() },
        });

        return { id: user.id, email: user.email, name: user.fullName, role: user.role };
      },
    }),
  ],
});
