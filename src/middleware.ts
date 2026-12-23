import NextAuth from "next-auth";
import { authConfig } from "@/lib/auth.config";

const { auth } = NextAuth(authConfig);

/**
 * Middleware sprawdza wylacznie obecnosc sesji (edge, bez dostepu do bazy).
 * Rola i status konta czytane sa swiezo z bazy w `requireUser()` — dezaktywacja
 * konta dziala natychmiast, bez czekania na wygasniecie tokenu (spec 06).
 */
/** Strony publiczne — polityka prywatnosci musi byc osiagalna bez konta (art. 13/14 RODO, ekran zgody Google). */
const PUBLIC_PAGES = new Set(["/polityka-prywatnosci"]);

/** Metody, ktore cos zmieniaja — tylko je sprawdzamy pod katem zadan z obcej strony. */
const MUTATING = new Set(["POST", "PUT", "PATCH", "DELETE"]);

export default auth((req) => {
  const isLoggedIn = !!req.auth;
  const { pathname } = req.nextUrl;

  // Ochrona przed CSRF, druga warstwa obok ciasteczka sesji SameSite=Lax: przegladarka
  // podpisuje kazde zadanie naglowkiem Sec-Fetch-Site, ktorego strona nie podrobi.
  // Zadanie zmieniajace dane, wyslane z obcej witryny, odpada tu, zanim dotknie sesji.
  // Brak naglowka (stare przegladarki, curl) przepuszczamy — wtedy chroni SameSite.
  if (pathname.startsWith("/api/") && MUTATING.has(req.method)) {
    const site = req.headers.get("sec-fetch-site");
    if (site === "cross-site" || site === "same-site") {
      return Response.json({ error: "Żądanie z obcej witryny odrzucone" }, { status: 403 });
    }
  }

  if (PUBLIC_PAGES.has(pathname)) return;

  if (pathname === "/login") {
    if (isLoggedIn) return Response.redirect(new URL("/dashboard", req.nextUrl));
    return;
  }
  // Strony z linkow w mailach (logowanie linkiem, ustawienie hasla) dzialaja bez sesji
  // i autoryzuja sie jednorazowym tokenem. Zalogowanym tez ich nie zabieramy —
  // ktos moze ustawiac haslo na komputerze, na ktorym jest zalogowany kto inny.
  if (pathname.startsWith("/login/")) return;
  if (!isLoggedIn) {
    // API odpowiada kodem, nie przekierowaniem: `fetch` szedl za 302 na strone logowania
    // i dostawal HTML ze statusem 200, a integracje nie mialy jak odroznic braku sesji.
    if (pathname.startsWith("/api/")) {
      return Response.json({ error: "Wymagane logowanie" }, { status: 401 });
    }
    const url = new URL("/login", req.nextUrl);
    url.searchParams.set("callbackUrl", pathname);
    return Response.redirect(url);
  }
});

export const config = {
  // Trzy trasy sa poza sesja celowo, bo autoryzuja sie same:
  //  - `api/calendar`  — kalendarz zewnetrzny, token w adresie,
  //  - `api/cron`      — scheduler, naglowek z sekretem,
  //  - `api/google/calendar/callback` — powrot ze zgody Google, podpisany `state`.
  // Powrot z domeny Google przychodzi bez gwarancji ciasteczka sesji, a middleware
  // odsylal go na /login, przez co trasa nigdy nie wykonywala wlasnej obslugi
  // (ani weryfikacji `state`, ani komunikatu o odmowie zgody).
  matcher: [
    "/((?!api/auth|api/calendar|api/cron|api/google/calendar/callback|_next/static|_next/image|favicon.ico|.*\\.svg$).*)",
  ],
};
