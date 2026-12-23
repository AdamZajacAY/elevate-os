/**
 * Sciezka powrotu po zalogowaniu (`callbackUrl`, `next`) — wylacznie wzgledna
 * sciezka w tej aplikacji, inaczej link do logowania bylby furtka do przekierowan
 * na obca strone (np. podrobiony ekran "sesja wygasla, zaloguj sie ponownie").
 *
 * Odrzuca:
 *  - adresy bezwzgledne i z innym schematem (`https://…`, `javascript:…`),
 *  - adresy bez schematu (`//obca.pl`) i ich warianty z `\` — przegladarki traktuja
 *    `\` jak `/`,
 *  - znaki sterujace: przegladarka wycina tabulator i nowa linie z adresu, wiec
 *    `/\t/obca.pl` zamienia sie w `//obca.pl`,
 *  - ekrany logowania (petla po zalogowaniu).
 *
 * Wspolna dla serwera (link z e-maila) i przegladarki (formularz logowania).
 */
export function safeCallbackPath(value: unknown): string | null {
  if (typeof value !== "string") return null;
  if (/[\u0000-\u001f\u007f]/.test(value)) return null;
  if (!value.startsWith("/") || value.startsWith("//") || value.includes("\\")) return null;
  if (value === "/login" || value.startsWith("/login/") || value.startsWith("/login?")) return null;
  return value.slice(0, 300);
}
