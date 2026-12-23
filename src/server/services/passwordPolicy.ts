/**
 * Zasady hasel ponad minimalna dlugosc.
 *
 * Repozytorium jest publiczne, a README wymienia hasla kont demonstracyjnych —
 * kazdy moze je przeczytac. Na produkcji takie haslo nie loguje (nawet gdyby
 * ktos przez pomylke wsypal tam dane demonstracyjne) i nigdzie nie da sie go ustawic.
 * Do tego krotka lista hasel, od ktorych zaczyna sie kazdy slownik atakujacego.
 */

/** Hasla opublikowane w README i w `prisma/seed.ts`. */
const PUBLISHED = new Set(["Admin2026!", "Haslo2026!"]);

/** Najczestsze hasla spelniajace wymog 10 znakow — porownanie bez wielkosci liter. */
const COMMON = new Set(
  [
    "1234567890",
    "12345678910",
    "0987654321",
    "1111111111",
    "qwertyuiop",
    "qwerty1234",
    "qwerty12345",
    "password12",
    "password123",
    "password1!",
    "password123!",
    "haslo12345",
    "haslo123456",
    "zaq12wsxcde",
    "1qaz2wsx3edc",
    "adviseyou1",
    "adviseyou123",
    "adviseyou1!",
    "elevateos1",
    "elevateos123",
    "administrator",
    "admin12345",
    "admin123456",
    "welcome123",
    "zaq1@wsx3edc",
  ].map((p) => p.toLowerCase()),
);

export function isPublishedPassword(password: string): boolean {
  return PUBLISHED.has(password);
}

/** Powod odrzucenia hasla albo null, gdy haslo jest w porzadku. Dlugosc sprawdza schemat. */
export function passwordProblem(password: string, email?: string | null): string | null {
  if (isPublishedPassword(password)) {
    return "To hasło jest publicznie znane (konto demonstracyjne). Wybierz inne.";
  }
  const lower = password.toLowerCase();
  if (COMMON.has(lower)) return "To hasło jest na liście najczęściej używanych. Wybierz inne.";
  if (/^(.)\1+$/.test(password)) return "Hasło nie może składać się z jednego powtórzonego znaku.";
  const local = email?.split("@")[0]?.toLowerCase();
  if (local && local.length >= 4 && lower.includes(local)) {
    return "Hasło nie może zawierać nazwy konta z adresu e-mail.";
  }
  return null;
}

/** Na produkcji hasla demonstracyjne nie loguja — sprawdzane przed porownaniem skrotu. */
export function publishedPasswordBlocked(password: string): boolean {
  return process.env.NODE_ENV === "production" && isPublishedPassword(password);
}
