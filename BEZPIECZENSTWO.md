# Bezpieczeństwo i ochrona danych — ELEVATE OS

Dokument opisuje, jak ELEVATE OS chroni dane i jak realizuje obowiązki wynikające z RODO.
Uzupełnia [README.md](README.md), które opisuje funkcje produktu.

> **Zastrzeżenie.** To opis techniczny tego, co robi oprogramowanie — nie jest to opinia
> prawna ani gotowa dokumentacja zgodności. Ocenę podstaw prawnych, umowy powierzenia
> i politykę prywatności AdviseYou musi zatwierdzić osoba odpowiedzialna za zgodność.

---

## 1. Kontrola dostępu

Trzy warstwy, każda odpowiada na inne pytanie:

| Warstwa | Pytanie | Plik |
|---|---|---|
| RBAC | Czy ta **rola** widzi ten **moduł**? | [`src/lib/rbac.ts`](src/lib/rbac.ts) |
| Dostęp do rekordu | Czy ten **użytkownik** widzi ten **rekord**? | [`src/server/access.ts`](src/server/access.ts) |
| Redakcja pól | Czy ta rola widzi **te pola**? | [`src/lib/redact.ts`](src/lib/redact.ts) |

Sama zgoda na moduł nie wystarcza: moduł `projects` czyta każda rola, ale zakres projektów
konsultanta jest węższy niż cały portfel. Każda trasa API operująca na identyfikatorze
przysłanym przez klienta przechodzi przez `access.ts` — bez tego identyfikator z cudzego
projektu dawał dostęp do danych.

**CRM konsultanta jest zawężony do jego sprzedaży.** Konsultant widzi klientów, których
jest opiekunem, i tych, u których prowadzi szansę, a do tego szanse swoje i przy swoich
klientach (`clientScopeWhere`, `opportunityScopeWhere`). Rekord spoza zakresu zwraca 404.
Opiekuna klienta i szansy zmienia tylko Partner albo Administrator.

**Zapis na karcie projektu ma Administrator i opiekun projektu** (`canWriteProject`,
`canWriteProjectById`): skład zespołu, kamienie milowe, ryzyka, harmonogram, checklista.
Partner czyta cały portfel, ale zmienia tylko projekty, których jest opiekunem. Wykonawca
prowadzi swoje zadania i rejestruje czas także w cudzym projekcie. Do audytu z 23.12.2026
trasy zespołu, kamieni, ryzyk i harmonogramu przepuszczały każdego, kto projekt widzi —
interfejs ukrywał przyciski, ale API nie.

**API bez sesji odpowiada `401` w JSON**, a nie przekierowaniem na stronę logowania —
`fetch` dostawał wcześniej HTML ze statusem 200.

**Uprawnienia czytane są świeżo z bazy przy każdym żądaniu**
([`session.ts`](src/server/session.ts)), więc dezaktywacja konta i zmiana roli działają
natychmiast, bez czekania na wygaśnięcie tokenu sesji.

### Redakcja finansowa
Pola `budget`, `contractValue`, `quotedValue`, `hourlyRate`, `value`, `rateSnapshot` są
zerowane **na granicy odpowiedzi serwera**, nie ukrywane w komponencie. Konsultant nie
dostaje tych wartości nawet w surowej odpowiedzi API. Mapa pól jest w jednym miejscu
(`FINANCIAL_FIELDS`), więc nowe pole finansowe wystarczy dopisać raz. Jeden wyjątek, celowy:
wartość szansy (`value`) konsultant dostaje przy szansach, które prowadzi
(`redactOpportunity`), bo bez wyceny nie poprowadzi oferty.

---

## 2. Uwierzytelnianie

- **Hasła**: bcrypt z kosztem 12. Hash nigdy nie jest serializowany do odpowiedzi
  ani do eksportu danych.
- **Zasady haseł** ([`passwordPolicy.ts`](src/server/services/passwordPolicy.ts)): minimum
  10 znaków, a do tego odrzucane są hasła z krótkiej listy najczęstszych, jeden powtórzony
  znak i hasło zawierające nazwę konta z adresu e-mail. Sprawdzane wszędzie, gdzie hasło
  się ustawia: panel administratora, link do ustawienia hasła.
- **Hasła kont demonstracyjnych** (README, `prisma/seed.ts`) są publiczne, bo repozytorium
  jest publiczne. Nie da się ich nigdzie ustawić, a **na produkcji nie logują** —
  nawet gdyby ktoś przez pomyłkę wsypał tam dane demonstracyjne. Próba trafia do dziennika
  jako `LOGIN_BLOCKED_PUBLIC_PASSWORD`.
- **Równy czas odpowiedzi**: hasło jest porównywane ze skrótem także wtedy, gdy konta nie ma
  (skrót zastępczy). Wcześniej odpowiedź dla nieistniejącego adresu przychodziła o ~250 ms
  szybciej i zdradzała, kto ma konto.
- **Powrót po zalogowaniu** (`callbackUrl`, `next`) przyjmuje wyłącznie ścieżkę wewnątrz
  aplikacji ([`safePath.ts`](src/lib/safePath.ts)). Odrzucane są adresy bezwzględne,
  `//obca.pl`, warianty z `\` i ze znakami sterującymi (`/\t/obca.pl` przeglądarka
  zamienia na `//obca.pl`). Wcześniej formularz logowania hasłem przechodził pod dowolny
  adres z `?callbackUrl=`.
- **Blokada logowania**: 5 nieudanych prób w oknie 15 minut na parę (IP, e-mail) **oraz**
  20 prób na sam e-mail niezależnie od adresu. Drugi limit istnieje dlatego, że nagłówek
  `X-Forwarded-For` pochodzi od klienta i można go zmyślić — ufamy mu wyłącznie, gdy
  wdrożenie deklaruje `TRUST_PROXY=true`.
- **Komunikat logowania** nie rozróżnia złego hasła od nieistniejącego konta ani od blokady —
  nie jest wyrocznią o istnieniu adresu w systemie.
- **Link logowania z e-maila**: token 32-bajtowy, w bazie leży wyłącznie jego skrót SHA-256,
  ważność 15 minut, jednorazowy, najwyżej 3 linki na adres w 15 minut. Nowy link unieważnia
  poprzedni. Link ustawienia hasła działa 48 godzin, na tych samych zasadach.
- **Google OAuth** wymaga zweryfikowanego adresu (`email_verified`). Na konto już istniejące
  wpuszcza, gdy jest aktywne. **Nowe konto zakłada wyłącznie dla konta Workspace firmy**
  (claim `hd` równy `GOOGLE_WORKSPACE_DOMAIN`), z najniższą rolą. Samo dopasowanie końcówki
  adresu nie wystarcza: prywatne konto Google założone na służbowy adres przechodzi
  weryfikację, choć jego właściciel mógł dawno stracić dostęp do skrzynki.

### Weryfikacja dwuetapowa (TOTP)

Każdy użytkownik włącza ją sam w Usprawnienia → **Weryfikacja dwuetapowa**: kod QR albo klucz
do wpisania w aplikacji uwierzytelniającej, potwierdzenie pierwszym kodem, 8 kodów zapasowych
pokazanych jeden raz. Standard RFC 6238 (HMAC-SHA1, 6 cyfr, krok 30 s, tolerancja ±1 krok).

| Zasada | Dlaczego |
|---|---|
| Kod wymagany przy logowaniu hasłem **i** linkiem z e-maila | link z e-maila to ten sam pierwszy składnik co hasło (dostęp do skrzynki) |
| Zły kod przy linku z e-maila nie zużywa linku | kod sprawdzany jest przed zużyciem tokenu |
| Ten sam kod nie zaloguje drugi raz | zapamiętany ostatni zużyty krok czasowy, zapis warunkowy |
| Zły kod liczy się do limitu prób logowania; sukces zapisywany dopiero po kodzie | zapis sukcesu po samym haśle kasował licznik — 6 cyfr dałoby się zgadywać bez końca |
| Sekret zaszyfrowany AES-256-GCM, kody zapasowe tylko jako skróty SHA-256 | wyciek kopii bazy nie pozwala generować kodów |
| Wyłączenie i nowe kody zapasowe wymagają aktualnego kodu | sama sesja na pozostawionym komputerze nie zdejmuje zabezpieczenia |
| Administrator resetuje weryfikację cudzego konta (zgubiony telefon) i to wylogowuje osobę | skradziony telefon nie zostawia ważnych sesji |
| Logowanie przez Google nie pyta o kod | tożsamość potwierdza Google; drugi składnik zapewnia polityka konta Google Workspace |

Panel kont pokazuje, kto ma weryfikację włączoną; konta Administratora i Partnera bez niej
są wyróżnione. Weryfikacja jest dobrowolna — wymuszenie dla ról jest decyzją organizacyjną
(sekcja 10).

### Sesje i ich odwoływanie

Sesja to JWT ważny 12 godzin. Token niesie chwilę zalogowania (`authTime`); każde żądanie
porównuje ją z polem `sessionsValidAfter` konta ([`session.ts`](src/server/session.ts)).
Sesja wystawiona wcześniej jest odrzucana, choć jej podpis nadal jest poprawny.

| Zdarzenie | Skutek |
|---|---|
| Zmiana hasła — własna z linku albo przez Administratora | wszystkie sesje konta wygasają; niewykorzystane linki logowania i zmiany hasła przestają działać |
| „Wyloguj na wszystkich urządzeniach" (Usprawnienia → Twoje dane i prywatność) | wszystkie sesje konta wygasają, łącznie z bieżącą |
| Dezaktywacja konta | natychmiast, przy następnym żądaniu |
| Reset weryfikacji dwuetapowej przez Administratora | wszystkie sesje konta wygasają |

Odrzucona sesja trafia na `/login/wyloguj`, które kasuje ciasteczko i wraca na stronę
logowania z komunikatem. Bez tego przekierowania middleware widziałby ważny podpis
i odsyłał z logowania z powrotem do aplikacji — w pętli.

---

## 3. Sekrety i szyfrowanie

| Sekret | Ochrona |
|---|---|
| Hasła użytkowników | bcrypt (koszt 12), nieodwracalnie |
| Tokeny OAuth Google | **AES-256-GCM w spoczynku** ([`crypto.ts`](src/server/services/crypto.ts)) |
| Token subskrypcji kalendarza | 32 bajty losowe, odwoływalny przez wygenerowanie nowego; nie trafia do kopii zapasowych |
| Sekret weryfikacji dwuetapowej | **AES-256-GCM w spoczynku**, jak tokeny Google |
| Kody zapasowe weryfikacji | skrót SHA-256, każdy działa raz |
| `CRON_SECRET` | porównanie stałoczasowe (`timingSafeEqual`) |
| `state` w OAuth | HMAC-SHA256 z `AUTH_SECRET`, ważność 10 minut |

Klucz szyfrujący wyprowadzany jest z `AUTH_SECRET` przez HKDF z odrębną etykietą — nie jest
tym samym bajtem co sekret sesji, a jednocześnie nie wprowadza kolejnej zmiennej
środowiskowej, którą ktoś zapomni ustawić. AES-GCM szyfruje i uwierzytelnia naraz: podmiana
szyfrogramu w bazie kończy się błędem, nie cichym zwróceniem śmieci.

**Wyciek pliku bazy albo kopii zapasowej nie oddaje dostępu do kalendarzy użytkowników.**

---

## 4. Trasy wywoływane przez maszyny

Trzy trasy są celowo wyłączone z sesji, bo ich klient nie obsłuży przekierowania na `/login`:

| Trasa | Autoryzacja |
|---|---|
| `/api/calendar` | osobisty token w adresie (aplikacja kalendarza nie ma ciasteczka) |
| `/api/cron/*` | nagłówek `Authorization: Bearer $CRON_SECRET` |
| `/api/google/calendar/callback` | podpisany parametr `state` (powrót z domeny Google) |

Trasy wołane przez harmonogram mieszkają pod wspólnym prefiksem `/api/cron`, żeby nie
dokładać wyjątku do middleware przy każdym nowym endpoincie.

Jedyna strona dostępna bez logowania poza samym logowaniem to `/polityka-prywatnosci`:
klauzula informacyjna musi być osiągalna dla osób, które konta nie mają (art. 14 RODO).

---

## 5. Nagłówki i transport

Ustawiane w [`next.config.ts`](next.config.ts):

- `Content-Security-Policy` z zamkniętą listą domen — dozwolone wyłącznie
  `wl-api.mf.gov.pl`, `api-krs.ms.gov.pl`, `dane.biznes.gov.pl`. Każde inne połączenie
  wychodzące z przeglądarki jest blokowane.
- CSP domyka też wtyczki (`object-src 'none'`), a na produkcji podnosi każde odwołanie
  po http do https (`upgrade-insecure-requests`).
- `X-Frame-Options: DENY` — ochrona przed clickjackingiem.
- `X-Content-Type-Options: nosniff`
- `Referrer-Policy: strict-origin-when-cross-origin`
- `Permissions-Policy` — kamera, mikrofon i geolokalizacja wyłączone.
- `Cross-Origin-Opener-Policy: same-origin` i `Cross-Origin-Resource-Policy: same-origin` —
  obca strona nie dostaje uchwytu do okna aplikacji, a odpowiedzi nie dają się osadzić
  na cudzych stronach.
- `Strict-Transport-Security` (produkcja) — `max-age=63072000; includeSubDomains; preload`.
- Bez `X-Powered-By` — odpowiedź nie podpowiada, na czym stoi aplikacja.

**Znane ustępstwo:** CSP dopuszcza `'unsafe-inline'` w skryptach, bo Next.js wstrzykuje
skrypty hydratacji inline. Domknięcie wymaga CSP z nonce generowanym w middleware —
opisane w sekcji 10.

### Fałszowanie żądań (CSRF)

Dwie niezależne warstwy:

1. Ciasteczko sesji ma `SameSite=Lax` — przeglądarka nie dołącza go do żądań `POST`,
   `PATCH` i `DELETE` wysłanych z innej witryny.
2. Middleware odrzuca z kodem 403 każde żądanie zmieniające dane w `/api/*`, któremu
   przeglądarka nadała nagłówek `Sec-Fetch-Site: cross-site` albo `same-site`. Tego
   nagłówka strona nie może ustawić sama. Druga wartość blokuje też ataki z poddomen,
   przed którymi `SameSite` nie chroni.

Żądania bez nagłówka (narzędzia, harmonogram) przechodzą dalej i podlegają zwykłej
autoryzacji.

---

## 6. Eksport danych

Raport executive eksportowany do CSV przechodzi przez escapowanie chroniące przed
**wstrzyknięciem formuły**: komórka zaczynająca się od `=`, `+`, `-` albo `@` jest przez
Excela i Arkusze Google traktowana jak formuła, więc nazwa projektu w rodzaju `=1+1`
wykonałaby się u odbiorcy raportu. Apostrof z przodu wymusza interpretację jako tekst.

Feed iCal escapuje znaki specjalne wg RFC 5545 (średnik, przecinek, ukośnik, nowa linia).

---

## 7. Ślad audytowy

Każda operacja zapisu trafia do dziennika ([`audit.ts`](src/server/services/audit.ts)):
kto, co, na czym, kiedy, z jakimi zmianami. Hasła i tokeny **nigdy** nie trafiają do
dziennika — przy zmianie hasła zapisujemy wyłącznie flagę `passwordChanged: true`.

Dziennik jest widoczny w panelu administracyjnym (zakładka „Dziennik audytu") i podlega
retencji 2 lat.

**Anonimizacja czyści też dziennik.** Pole `meta` wpisów dotyczących anonimizowanych
rekordów (konto, klient, kontakty, szanse, notatki, zadania, ekspert) zawiera zmienione
wartości, czyli nazwiska, adresy i notatki. Te pola są zastępowane znacznikiem
`{"usunieto": "anonimizacja RODO"}`. Zostaje sam fakt operacji: kto, co i kiedy zrobił.
Bez tego „usunięte" dane dało się odczytać z historii zmian przez kolejne 2 lata.

Wpisy sprzątania retencji zapisują wyłącznie liczby („usunięto 12 prób logowania"),
nigdy listę rekordów.

---

## 8. Kopie zapasowe

Zrzut logiczny wszystkich tabel w JSON. **Dzienna** robi się sama przy pierwszym ruchu dnia
i leży w bazie (gzip) przez 14 dni; **ręczną** Administrator pobiera z panelu. Pobierać
kopie może wyłącznie Administrator, a każde pobranie trafia do dziennika audytu.

- W kopii są wszystkie dane osobowe i skróty haseł; nie ma tokenów Google, linków
  logowania ani tokenów subskrypcji kalendarza (po odtworzeniu każdy generuje nowy adres
  subskrypcji). Sekret weryfikacji dwuetapowej zostaje — jest zaszyfrowany, a bez niego
  odtworzone konta z weryfikacją nie mogłyby się zalogować.
- Dane osoby zanonimizowanej zostają w kopiach dziennych najdłużej 14 dni — po tym czasie
  kopia z nimi jest kasowana. Po odtworzeniu bazy z kopii trzeba ponowić anonimizacje
  z rejestru żądań RODO.

> **Do zrobienia przed produkcją:** kopia dzienna leży w tej samej bazie, więc nie chroni
> przed jej utratą. Kopie poza serwerem — plan bazy z kopiami hostingu albo regularnie
> pobierana kopia przechowywana w zaszyfrowanym miejscu.

---

## 9. RODO — realizacja obowiązków

### Kategorie danych i podstawy przetwarzania

| Kategoria | Zakres | Podstawa (art. 6 RODO) |
|---|---|---|
| Konta pracowników | imię, nazwisko, e-mail, stanowisko, FTE, stawka | ust. 1 lit. b (umowa) i lit. f |
| Kontakty u klienta | imię, nazwisko, stanowisko, e-mail, telefon, poziom decyzyjny | ust. 1 lit. f — realizacja i rozliczenie projektu |
| Eksperci zewnętrzni | imię, nazwisko, specjalizacja, firma, e-mail, telefon, stawka, dostępność, ocena | ust. 1 lit. b i lit. f |
| Dane firmowe klienta | nazwa, NIP, KRS, REGON, adres | ust. 1 lit. b i lit. c (obowiązki podatkowe) |
| Ewidencja czasu pracy | godziny, daty, autor, notatka | ust. 1 lit. c (rachunkowość) i lit. f |
| Bezpieczeństwo | e-mail i adres IP prób logowania; dziennik: id konta, operacja, encja, czas | ust. 1 lit. f — ochrona systemu |

Dane firmowe spółki prawa handlowego nie są danymi osobowymi, ale dla jednoosobowej
działalności są — dlatego traktujemy je tak samo. Pełny rejestr czynności przetwarzania
(art. 30) jest w [RODO.md](RODO.md).

### Obowiązek informacyjny (art. 13 i 14)

- Publiczna **polityka prywatności** pod `/polityka-prywatnosci`. Okresy retencji czyta
  wprost ze stałych w [`retention.ts`](src/lib/retention.ts), które napędzają też
  sprzątanie, więc tekst nie rozjedzie się z działaniem systemu.
- **Klauzula skrócona** pod formularzem logowania odsyła do polityki.
- Dane Administratora (nazwa, adres, kontakt, wersja polityki) są w jednym miejscu:
  [`legal.ts`](src/lib/legal.ts).
- Osoby kontaktowe i eksperci nie logują się do systemu, więc polityka sama do nich nie
  dotrze. Link do niej trzeba dodać w stopce firmowej poczty i w umowach — patrz [RODO.md](RODO.md).

### Prawa podmiotów danych

Panel administracyjny → zakładka **RODO** ([`GdprPanel`](src/components/admin/GdprPanel.tsx)).
Podmiot żądania: konto pracownika, pojedyncza osoba kontaktowa, ekspert zewnętrzny albo
klient z wszystkimi kontaktami.

| Prawo | Realizacja |
|---|---|
| Dostęp (art. 15) i przenoszenie (art. 20) | `GET /api/gdpr/export` — JSON do odczytu maszynowego. **Każdy pobiera własne dane bez pytania Administratora** (Usprawnienia → Twoje dane i prywatność): to prawo osoby, której dane dotyczą, nie przywilej. Eksport konta obejmuje też próby logowania, metadane linków logowania, dziennik własnych działań i własne żądania RODO. Dane innych osób wydaje Administrator. |
| Usunięcie (art. 17) | `POST /api/gdpr/anonymize` — anonimizacja, wyłącznie Administrator, operacja nieodwracalna |
| Sprzeciw (art. 21) | wobec przetwarzania z prawnie uzasadnionego interesu — realizowany anonimizacją osoby kontaktowej, bez ruszania klienta |
| Sprostowanie (art. 16) | zwykła edycja rekordu w aplikacji |
| Udokumentowanie odpowiedzi (art. 12 ust. 3) | Rejestr żądań `zadania_rodo` — każdy eksport i anonimizacja zostawia ślad |

Żądanie pojedynczej osoby kontaktowej nie wymaga już anonimizacji całego klienta,
czyli wszystkich jego kontaktów, notatek i komentarzy.

### Dlaczego anonimizacja, a nie usunięcie

Twarde skasowanie klienta zabrałoby rentowność projektów, które już się rozliczyły, a wpisy
czasu i faktury podlegają odrębnym terminom przechowywania (ustawa o rachunkowości — 5 lat).
Zastępujemy więc dane osobowe znacznikami, zostawiając rekordy finansowe bez możliwości
powiązania z osobą. Po anonimizacji klienta projekt `PRJ-0003` nadal ma wartość umowy
56 000 zł, ale nie wiadomo już, czyj był.

Co dokładnie znika przy każdym rodzaju anonimizacji:

| Podmiot | Zakres |
|---|---|
| Konto pracownika | dane konta; dezaktywacja; hash hasła, token kalendarza, tokeny Google, powiadomienia, próby logowania (**przed** podmianą adresu, bo są kluczowane e-mailem); `meta` w dzienniku |
| Klient | dane firmowe i wszystkie kontakty; uczestnicy i treść notatek ze spotkań; opisy i miejsca zadań; komentarze; notatki, uzasadnienia i powody przegranej w szansach; `meta` w dzienniku |
| Osoba kontaktowa | dane kontaktu; miejsce spotkań, w których brała udział; jej nazwisko na listach uczestników notatek; `meta` w dzienniku. Treści notatek z jej udziałem nie da się oczyścić automatycznie — panel podaje ich liczbę do przejrzenia |
| Ekspert zewnętrzny | nazwisko, firma, dane kontaktowe, ocena, notatki; `meta` w dzienniku. Stawka i przypisania do projektów zostają dla rozliczeń — bez nazwiska nie wskazują już osoby |

Spotkania z Kalendarza Google, w których występowały zanonimizowane dane, są
przepisywane w kalendarzach użytkowników przy najbliższej synchronizacji.

### Retencja (art. 5 ust. 1 lit. e)

Wszystkie okresy są stałymi w [`retention.ts`](src/lib/retention.ts) — ten sam plik czyta
polityka prywatności, panel RODO i sprzątanie.

| Dane | Okres | Uzasadnienie |
|---|---|---|
| Próby logowania | 30 dni | okno blokady i analiza incydentu |
| Linki logowania i zmiany hasła | 30 dni od wygaśnięcia | analiza incydentu |
| Przeczytane powiadomienia | 30 dni | po miesiącu nie niosą informacji |
| Dziennik audytu | 2 lata | odtworzenie historii zmian |
| Kopie dzienne | 14 dni | odtworzenie po awarii |
| Dane klienta | 5 lat od zamknięcia ostatniego projektu | terminy podatkowe i rachunkowe |
| Potencjalny klient bez projektu | przegląd po 2 latach bez aktywności | brak podstawy do dłuższego trzymania danych kontaktowych |

**Sprzątanie uruchamia się samo** raz dziennie, przy pierwszym ruchu po północy (czasu
polskiego). Plan free na Render nie ma harmonogramu, więc bez tego retencja istniałaby
tylko na papierze. Ten sam mechanizm co kopie dzienne: `after()` po odpowiedzi, blokada
na 10 minut i sprawdzenie w dzienniku, czy dziś już się odbyło. Można je też uruchomić
przyciskiem w panelu albo przez `POST /api/cron/cleanup`.

Klientów i potencjalnych klientów **nie anonimizujemy automatycznie**: decyzja o usunięciu
danych kontrahenta ma skutki umowne i księgowe, więc zostaje przy człowieku. System
wylicza datę końca retencji i pokazuje obie listy do rozpatrzenia w panelu RODO.

### Minimalizacja

Z profilu Google bierzemy wyłącznie e-mail i imię — reszta jest odrzucana. Zgoda na
kalendarz jest **osobna od logowania**, więc logowanie nie wymusza oddania dostępu do
kalendarza. Poczta transakcyjna niesie powód i link, nigdy pól finansowych ani danych
klientów — wychodzi poza kontrolowany kanał.

---

## 10. Czego brakuje

Stan po audycie z 23.12.2026 — szczegóły w [AUDYT-2026-12.md](AUDYT-2026-12.md)
(wcześniejszy: [AUDYT-BEZPIECZENSTWA.md](AUDYT-BEZPIECZENSTWA.md)).

| Obszar | Stan | Kto |
|---|---|---|
| Repozytorium kodu jest publiczne | do przełączenia na prywatne: kod nie zawiera sekretów, ale ujawnia całą architekturę zabezpieczeń | właściciel repozytorium |
| Kopie zapasowe poza serwerem, szyfrowane | kopia dzienna jest automatyczna, ale leży w tej samej bazie; plan free bazy na Render nie ma kopii | decyzja o płatnym planie |
| Umowy powierzenia z podprocesorami | Render, Resend, Google — do zaakceptowania (zwykle DPA w panelu dostawcy) | Administrator danych |
| Polityka prywatności | napisana, z pełnymi danymi rejestrowymi spółki (23.12.2026); do zatwierdzenia i publikacji linku na adviseyou.pl | Administrator danych |
| Wymuszenie weryfikacji dwuetapowej | weryfikacja jest wdrożona i dobrowolna; zalecane włączenie co najmniej dla Administratora i Partnera, a potem decyzja o wymuszeniu | Administrator |
| Poczta transakcyjna w produkcji | nieskonfigurowana: nie działa logowanie linkiem, powiadomienia zostają w aplikacji, link do hasła Administrator przekazuje sam | operacje |
| CSP bez `'unsafe-inline'` | wymaga nonce w middleware | rozwój |
| Ograniczanie liczby żądań poza logowaniem | limity są na logowaniu i linkach z e-maila, nie na reszcie API | rozwój |
| Odtworzenie z kopii przez interfejs | robi się ręcznie na serwerze | rozwój |
| Rotacja `AUTH_SECRET` | procedura opisana w [RODO.md](RODO.md); unieważnia sesje i tokeny Google | operacje |
| Rejestr naruszeń (art. 33 ust. 5) | wzór i procedura w [RODO.md](RODO.md); prowadzony poza systemem | Administrator danych |
