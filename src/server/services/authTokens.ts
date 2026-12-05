import { createHash, randomBytes } from "node:crypto";
import { prisma } from "@/lib/prisma";

/**
 * Jednorazowe linki z maila.
 *
 *  - MAGIC_LINK      — logowanie bez hasla; uzytkownik prosi o link sam, na ekranie logowania.
 *  - PASSWORD_RESET  — ustawienie nowego hasla; link wystawia administrator.
 *
 * Token to 32 losowe bajty (base64url). W bazie lezy tylko jego skrot SHA-256, wiec
 * wyciek bazy nie daje gotowych linkow. Wolny hash (bcrypt) nie jest tu potrzebny:
 * 256 bitow losowosci nie da sie zgadnac, w przeciwienstwie do hasla.
 */

export type AuthTokenPurpose = "MAGIC_LINK" | "PASSWORD_RESET";

/** Krotko dla logowania (link lezy w skrzynce), dluzej dla hasla (czeka, az ktos odczyta mail). */
export const TOKEN_TTL_MINUTES: Record<AuthTokenPurpose, number> = {
  MAGIC_LINK: 15,
  PASSWORD_RESET: 48 * 60,
};

/** Ile linkow logowania wolno wyslac na jeden adres w oknie — ochrona skrzynki przed zasypaniem. */
const MAGIC_LINK_LIMIT = 3;
const MAGIC_LINK_WINDOW_MINUTES = 15;

function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

/** Adres aplikacji do linkow w mailach — ten sam, ktorego uzywaja kalendarz i powiadomienia. */
export function appUrl(): string {
  return (process.env.AUTH_URL ?? "http://localhost:3002").replace(/\/+$/, "");
}

/**
 * Wystawia nowy token. Wczesniejsze, niewykorzystane tokeny tego samego celu
 * przestaja dzialac — w obiegu jest zawsze najwyzej jeden wazny link.
 */
export async function issueAuthToken(params: {
  userId: string;
  purpose: AuthTokenPurpose;
  createdById?: string | null;
}): Promise<{ token: string; expiresAt: Date }> {
  const token = randomBytes(32).toString("base64url");
  const now = new Date();
  const expiresAt = new Date(now.getTime() + TOKEN_TTL_MINUTES[params.purpose] * 60_000);

  await prisma.$transaction([
    prisma.authToken.updateMany({
      where: { userId: params.userId, purpose: params.purpose, usedAt: null },
      data: { usedAt: now },
    }),
    prisma.authToken.create({
      data: {
        userId: params.userId,
        purpose: params.purpose,
        tokenHash: hashToken(token),
        expiresAt,
        createdById: params.createdById ?? null,
        createdAt: now,
      },
    }),
  ]);

  return { token, expiresAt };
}

/** Czy wolno wyslac kolejny link logowania na to konto (limit w oknie czasowym). */
export async function canSendMagicLink(userId: string): Promise<boolean> {
  const since = new Date(Date.now() - MAGIC_LINK_WINDOW_MINUTES * 60_000);
  const recent = await prisma.authToken.count({
    where: { userId, purpose: "MAGIC_LINK", createdAt: { gte: since } },
  });
  return recent < MAGIC_LINK_LIMIT;
}

type TokenOwner = { id: string; email: string; fullName: string; role: string };

/** Wazny token = nieuzyty, niewygasly, konto aktywne i niezanonimizowane. */
async function findValid(token: string, purpose: AuthTokenPurpose) {
  if (!token || token.length > 200) return null;
  const row = await prisma.authToken.findUnique({
    where: { tokenHash: hashToken(token) },
    select: {
      id: true,
      purpose: true,
      usedAt: true,
      expiresAt: true,
      user: {
        select: { id: true, email: true, fullName: true, role: true, isActive: true, anonymizedAt: true },
      },
    },
  });
  if (!row || row.purpose !== purpose || row.usedAt || row.expiresAt <= new Date()) return null;
  if (!row.user.isActive || row.user.anonymizedAt) return null;
  return row;
}

/**
 * Sprawdza token bez zuzywania — strona z linku pokazuje formularz tylko dla
 * waznego linku. Samo otwarcie strony niczego nie zmienia: skanery poczty
 * (np. ochrona linkow w Outlooku) otwieraja linki, zanim zrobi to czlowiek.
 */
export async function peekAuthToken(
  token: string,
  purpose: AuthTokenPurpose,
): Promise<TokenOwner | null> {
  const row = await findValid(token, purpose);
  if (!row) return null;
  const { id, email, fullName, role } = row.user;
  return { id, email, fullName, role };
}

/**
 * Zuzywa token. Oznaczenie jako uzyty idzie warunkowo (`usedAt: null`), wiec przy
 * dwoch rownoleglych kliknieciach tylko jedno dostaje konto — drugie dostaje null.
 */
export async function consumeAuthToken(
  token: string,
  purpose: AuthTokenPurpose,
): Promise<TokenOwner | null> {
  const row = await findValid(token, purpose);
  if (!row) return null;

  const claimed = await prisma.authToken.updateMany({
    where: { id: row.id, usedAt: null },
    data: { usedAt: new Date() },
  });
  if (claimed.count !== 1) return null;

  const { id, email, fullName, role } = row.user;
  return { id, email, fullName, role };
}

/** Uniewaznia wszystkie wiszace linki danego celu — np. po zmianie hasla przez administratora. */
export async function revokeAuthTokens(userId: string, purpose: AuthTokenPurpose) {
  await prisma.authToken.updateMany({
    where: { userId, purpose, usedAt: null },
    data: { usedAt: new Date() },
  });
}

/** Sciezka powrotu po zalogowaniu — wylacznie wzgledna, inaczej link bylby furtka do przekierowan. */
export function safeCallbackPath(value: unknown): string | null {
  if (typeof value !== "string") return null;
  if (!value.startsWith("/") || value.startsWith("//") || value.includes("\\")) return null;
  if (value.startsWith("/login")) return null;
  return value.slice(0, 300);
}
