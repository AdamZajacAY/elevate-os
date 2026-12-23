import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { prisma } from "@/lib/prisma";
import { decryptSecret, encryptSecret } from "@/server/services/crypto";

/**
 * Weryfikacja dwuetapowa — kody jednorazowe z aplikacji (TOTP, RFC 6238).
 *
 * Standardowe parametry, ktore rozumie kazda aplikacja uwierzytelniajaca
 * (Google Authenticator, Microsoft Authenticator, 1Password, Bitwarden):
 * HMAC-SHA1, 6 cyfr, krok 30 sekund. Akceptujemy kod z kroku biezacego
 * i po jednym sasiednim — zegar telefonu rozjezdza sie o kilkanascie sekund.
 *
 * Sekret lezy w bazie zaszyfrowany (AES-256-GCM, jak tokeny Google): wyciek kopii
 * bazy nie pozwala generowac kodow. Kody zapasowe trzymamy wylacznie jako skroty.
 * Ten sam kod nie zaloguje drugi raz — zapamietujemy ostatni zuzyty krok.
 */

const ISSUER = "ELEVATE OS";
const STEP_SECONDS = 30;
const DIGITS = 6;
const WINDOW = 1;
const SECRET_BYTES = 20;
export const RECOVERY_CODE_COUNT = 8;

const B32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

export function base32Encode(buf: Buffer): string {
  let bits = 0;
  let value = 0;
  let out = "";
  for (const byte of buf) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      out += B32[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) out += B32[(value << (5 - bits)) & 31];
  return out;
}

export function base32Decode(text: string): Buffer {
  const clean = text.toUpperCase().replace(/[\s=-]/g, "");
  let bits = 0;
  let value = 0;
  const out: number[] = [];
  for (const ch of clean) {
    const idx = B32.indexOf(ch);
    if (idx < 0) throw new Error("Nieprawidłowy znak w kluczu");
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return Buffer.from(out);
}

export function currentStep(now = Date.now()): number {
  return Math.floor(now / 1000 / STEP_SECONDS);
}

/** Kod dla danego kroku czasowego (RFC 4226, dynamiczne obciecie). */
export function totpAt(secret: Buffer, step: number): string {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(step));
  const hmac = createHmac("sha1", secret).update(counter).digest();
  const offset = hmac[hmac.length - 1] & 0x0f;
  const binary =
    ((hmac[offset] & 0x7f) << 24) |
    (hmac[offset + 1] << 16) |
    (hmac[offset + 2] << 8) |
    hmac[offset + 3];
  return String(binary % 10 ** DIGITS).padStart(DIGITS, "0");
}

function safeEqual(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

/**
 * Krok, dla ktorego kod pasuje, albo null. Kroki nie nowsze niz `lastStep`
 * sa odrzucane — kod podejrzany przez ramie albo przechwycony nie zadziala drugi raz.
 */
export function matchTotp(
  secretBase32: string,
  code: string,
  lastStep: number | null,
  now = Date.now(),
): number | null {
  const clean = code.replace(/\s/g, "");
  if (!/^\d{6}$/.test(clean)) return null;
  const secret = base32Decode(secretBase32);
  const step = currentStep(now);
  for (let d = -WINDOW; d <= WINDOW; d++) {
    const s = step + d;
    if (lastStep !== null && s <= lastStep) continue;
    if (safeEqual(totpAt(secret, s), clean)) return s;
  }
  return null;
}

export function otpauthUri(secretBase32: string, email: string): string {
  const label = encodeURIComponent(`${ISSUER}:${email}`);
  const params = new URLSearchParams({
    secret: secretBase32,
    issuer: ISSUER,
    algorithm: "SHA1",
    digits: String(DIGITS),
    period: String(STEP_SECONDS),
  });
  return `otpauth://totp/${label}?${params.toString()}`;
}

// ── kody zapasowe ────────────────────────────────────────────────────────────

/** Postac kanoniczna: wielkie litery bez myslnikow i spacji — wpisany "abcd efgh" tez pasuje. */
function normalizeRecovery(code: string): string {
  return code.toUpperCase().replace(/[\s-]/g, "");
}

function hashRecovery(code: string): string {
  return createHash("sha256").update(normalizeRecovery(code)).digest("hex");
}

/** Osiem kodow po 10 znakow alfabetu base32 (50 bitow kazdy), w grupach dla czytelnosci. */
function newRecoveryCodes(): { plain: string[]; hashes: string[] } {
  const plain = Array.from({ length: RECOVERY_CODE_COUNT }, () => {
    const raw = base32Encode(randomBytes(7)).slice(0, 10);
    return `${raw.slice(0, 5)}-${raw.slice(5)}`;
  });
  return { plain, hashes: plain.map(hashRecovery) };
}

function parseHashes(value: string | null): string[] {
  if (!value) return [];
  try {
    const parsed = JSON.parse(value);
    return Array.isArray(parsed) ? parsed.filter((h): h is string => typeof h === "string") : [];
  } catch {
    return [];
  }
}

// ── operacje na koncie ───────────────────────────────────────────────────────

export type TwoFactorStatus = {
  enabled: boolean;
  enabledAt: Date | null;
  recoveryCodesLeft: number;
};

export async function twoFactorStatus(userId: string): Promise<TwoFactorStatus> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { totpEnabledAt: true, totpRecoveryCodes: true },
  });
  return {
    enabled: !!user?.totpEnabledAt,
    enabledAt: user?.totpEnabledAt ?? null,
    recoveryCodesLeft: parseHashes(user?.totpRecoveryCodes ?? null).length,
  };
}

/**
 * Poczatek konfiguracji: nowy sekret zapisany jako "oczekujacy" (bez daty wlaczenia).
 * Weryfikacja wlacza sie dopiero po wpisaniu pierwszego poprawnego kodu — inaczej
 * pomylka przy skanowaniu zamykalaby komus konto.
 */
export async function startTwoFactorSetup(
  userId: string,
  email: string,
): Promise<{ error: string } | { secret: string; uri: string }> {
  const current = await prisma.user.findUnique({ where: { id: userId }, select: { totpEnabledAt: true } });
  if (current?.totpEnabledAt) return { error: "Weryfikacja dwuetapowa jest już włączona" };

  const secret = base32Encode(randomBytes(SECRET_BYTES));
  await prisma.user.update({
    where: { id: userId },
    data: { totpSecret: encryptSecret(secret), totpEnabledAt: null, totpLastStep: null, totpRecoveryCodes: null },
  });
  return { secret, uri: otpauthUri(secret, email) };
}

/** Potwierdzenie pierwszym kodem — wlacza weryfikacje i zwraca kody zapasowe (pokazywane raz). */
export async function confirmTwoFactorSetup(
  userId: string,
  code: string,
): Promise<{ error: string } | { recoveryCodes: string[] }> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { totpSecret: true, totpEnabledAt: true },
  });
  if (!user?.totpSecret) return { error: "Najpierw rozpocznij konfigurację" };
  if (user.totpEnabledAt) return { error: "Weryfikacja dwuetapowa jest już włączona" };

  const step = matchTotp(decryptSecret(user.totpSecret), code, null);
  if (step === null) return { error: "Kod się nie zgadza. Sprawdź, czy zegar telefonu jest ustawiony automatycznie." };

  const codes = newRecoveryCodes();
  await prisma.user.update({
    where: { id: userId },
    data: { totpEnabledAt: new Date(), totpLastStep: step, totpRecoveryCodes: JSON.stringify(codes.hashes) },
  });
  return { recoveryCodes: codes.plain };
}

/**
 * Sprawdzenie drugiego skladnika przy logowaniu albo przy wylaczaniu weryfikacji.
 * Najpierw kod z aplikacji, potem kod zapasowy (zuzywany). Zapis kroku jest warunkowy,
 * wiec dwa rownolegle logowania tym samym kodem nie przejda oba.
 */
export async function verifySecondFactor(
  userId: string,
  code: string,
): Promise<{ ok: false } | { ok: true; method: "totp" | "recovery"; recoveryCodesLeft?: number }> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { totpSecret: true, totpEnabledAt: true, totpLastStep: true, totpRecoveryCodes: true },
  });
  if (!user?.totpSecret || !user.totpEnabledAt) return { ok: false };

  const step = matchTotp(decryptSecret(user.totpSecret), code, user.totpLastStep);
  if (step !== null) {
    const claimed = await prisma.user.updateMany({
      where: {
        id: userId,
        OR: [{ totpLastStep: null }, { totpLastStep: { lt: step } }],
      },
      data: { totpLastStep: step },
    });
    return claimed.count === 1 ? { ok: true, method: "totp" } : { ok: false };
  }

  const normalized = normalizeRecovery(code);
  if (normalized.length !== 10) return { ok: false };
  const hashes = parseHashes(user.totpRecoveryCodes);
  const hash = hashRecovery(normalized);
  const idx = hashes.findIndex((h) => safeEqual(h, hash));
  if (idx < 0) return { ok: false };

  const remaining = hashes.filter((_, i) => i !== idx);
  // Warunek na poprzednia liste — ten sam kod zapasowy nie przejdzie w dwoch zadaniach naraz.
  const claimed = await prisma.user.updateMany({
    where: { id: userId, totpRecoveryCodes: user.totpRecoveryCodes },
    data: { totpRecoveryCodes: JSON.stringify(remaining) },
  });
  return claimed.count === 1
    ? { ok: true, method: "recovery", recoveryCodesLeft: remaining.length }
    : { ok: false };
}

export async function regenerateRecoveryCodes(userId: string): Promise<string[]> {
  const codes = newRecoveryCodes();
  await prisma.user.update({
    where: { id: userId },
    data: { totpRecoveryCodes: JSON.stringify(codes.hashes) },
  });
  return codes.plain;
}

/** Wylaczenie — przez wlasciciela (po kodzie) albo przez Administratora (zgubiony telefon). */
export async function disableTwoFactor(userId: string): Promise<void> {
  await prisma.user.update({
    where: { id: userId },
    data: { totpSecret: null, totpEnabledAt: null, totpLastStep: null, totpRecoveryCodes: null },
  });
}

export async function hasTwoFactor(userId: string): Promise<boolean> {
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { totpEnabledAt: true } });
  return !!user?.totpEnabledAt;
}
