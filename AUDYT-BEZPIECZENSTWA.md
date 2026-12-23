# Audyt RODO i bezpieczeństwa — ELEVATE OS

**Data:** 07.12.2026 · **Zakres:** aplikacja ELEVATE OS (kod w tym repozytorium) i jej
wdrożenie na Render · **Dokumenty wynikowe:** [BEZPIECZENSTWO.md](BEZPIECZENSTWO.md)
(zabezpieczenia), [RODO.md](RODO.md) (rejestr czynności i procedury)

> Audyt techniczny przeprowadzony na kodzie źródłowym. Nie zastępuje opinii prawnej
> ani testu penetracyjnego wykonanego przez niezależny podmiot.

> **Kolejny audyt: 23.12.2026** — [AUDYT-2026-12.md](AUDYT-2026-12.md). Zamknął S13
> (weryfikacja dwuetapowa) i dziesięć nowych ustaleń; pozostałe otwarte pozycje z tej listy
> są tam przeniesione.

---

## Wynik w skrócie

| | Naprawione w kodzie | Otwarte — wymagają decyzji lub działań poza kodem |
|---|---|---|
| RODO | 11 | 4 |
| Bezpieczeństwo | 10 | 6 |

Najpoważniejsze problemy przed audytem:

1. **Zmiana hasła nie wylogowywała.** Przejęta sesja działała do 12 godzin po zmianie
   hasła.
2. **Retencja nie działała.** Sprzątanie danych było napisane, ale nic go nie
   uruchamiało — plan free na Render nie ma harmonogramu.
3. **Brak polityki prywatności** i klauzuli informacyjnej.
4. **„Usunięte" dane zostawały w dzienniku zmian** przez 2 lata po anonimizacji.
5. **Nie dało się zrealizować prawa jednej osoby kontaktowej** bez anonimizacji całego
   klienta. Eksperci zewnętrzni byli w ogóle poza zakresem narzędzi RODO.

Wszystkie pięć jest naprawione. Najważniejsze otwarte: **publiczne repozytorium kodu**,
**brak kopii zapasowych poza bazą** i **umowy powierzenia** z dostawcami.

---

## Metoda

- Przegląd kodu: uwierzytelnianie, sesje, middleware, kontrola dostępu do rekordów,
  trasy API, usługi RODO, kopie zapasowe, poczta, nagłówki HTTP.
- Zestawienie z RODO (art. 5, 12–22, 25, 28, 30, 32–35) i z OWASP Top 10 (2021).
- `npm audit` — znane podatności zależności.
- Testy w przeglądarce (Playwright) na lokalnej kopii: 35 scenariuszy RODO i sesji
  oraz 10 scenariuszy regresji tablicy zadań — wszystkie przeszły.

Wiarygodność: logowanie przez Google i synchronizacja kalendarza zmienione w audycie
są sprawdzone przez kompilację i przegląd, nie testem end-to-end — wymagają kluczy
Google, których nie ma w środowisku testowym.

---

## Ustalenia — RODO

| # | Waga | Ustalenie | Status |
|---|---|---|---|
| R1 | wysoka | Brak polityki prywatności i klauzuli informacyjnej (art. 13, 14) | **naprawione:** `/polityka-prywatnosci` publicznie, klauzula pod logowaniem. Do zatwierdzenia i uzupełnienia KRS/NIP |
| R2 | wysoka | Sprzątanie retencyjne nigdy się nie uruchamiało — brak harmonogramu na planie free | **naprawione:** uruchamia się samo raz dziennie przy pierwszym ruchu |
| R3 | średnia | Po anonimizacji nazwiska i notatki zostawały w polu `meta` dziennika audytu | **naprawione:** anonimizacja czyści `meta` wszystkich powiązanych wpisów |
| R4 | średnia | Żądanie jednej osoby kontaktowej wymagało anonimizacji całego klienta | **naprawione:** eksport i anonimizacja pojedynczego kontaktu |
| R5 | średnia | Eksperci zewnętrzni (osoby fizyczne) bez eksportu i anonimizacji | **naprawione** |
| R6 | średnia | Potencjalni klienci bez współpracy przechowywani bezterminowo | **naprawione:** lista do przeglądu po 2 latach bez aktywności |
| R7 | średnia | Eksport z art. 15 niepełny: bez prób logowania, historii własnych działań, części pól szans i zadań | **naprawione** |
| R8 | średnia | Anonimizacja klienta zostawiała notatki, uzasadnienia i powody przegranej w szansach sprzedaży | **naprawione** |
| R9 | niska | Zanonimizowane dane zostawały w wydarzeniach Kalendarza Google | **naprawione:** wydarzenia są przepisywane |
| R10 | niska | Pracownik nie miał w interfejsie przycisku pobrania własnych danych | **naprawione:** Usprawnienia → Twoje dane i prywatność |
| R11 | niska | Okresy retencji wpisane osobno w kodzie, panelu i dokumentacji | **naprawione:** jedno źródło — `src/lib/retention.ts` |
| R12 | wysoka | Brak umów powierzenia z Render, Resend i Google (art. 28) | **otwarte** — Administrator danych |
| R13 | średnia | Osoby kontaktowe nie są informowane o przetwarzaniu (art. 14) | **otwarte** — link do polityki w stopce e-maili i w umowach |
| R14 | średnia | Brak rejestru czynności, procedury naruszeń i rejestru naruszeń | **częściowo:** gotowe projekty w RODO.md; do zatwierdzenia |
| R15 | niska | Wstępna analiza wskazuje 2 kryteria oceny skutków (pracownicy, obłożenie na osobę) | **otwarte** — decyzja Administratora danych, RODO.md sekcja 6 |

## Ustalenia — bezpieczeństwo

| # | Waga | OWASP | Ustalenie | Status |
|---|---|---|---|---|
| S1 | wysoka | A07 | Zmiana hasła i dezaktywacja nie unieważniały wydanych sesji | **naprawione:** każde żądanie porównuje chwilę zalogowania z `sessionsValidAfter` |
| S2 | wysoka | A06 | Zależności ze znanymi podatnościami | **naprawione** w działającej aplikacji (next 15.5.29, Prisma 7.10.1, zod 4.6.7, narzędzia ESLint) |
| S3 | średnia | A07 | Zmiana hasła przez Administratora nie unieważniała linków logowania w obiegu | **naprawione** |
| S4 | średnia | A07 | Logowanie Google zakładało nowe konto po samej końcówce adresu, także dla prywatnego konta Google na służbowy adres — np. byłemu pracownikowi po anonimizacji | **naprawione:** nowe konto tylko dla konta Workspace firmy (`hd`) |
| S5 | średnia | A07 | Sesja konta wyłączonego wpadała w pętlę przekierowań | **naprawione:** `/login/wyloguj` |
| S6 | średnia | — | Brak „wyloguj na wszystkich urządzeniach" | **naprawione** |
| S7 | niska | A01 | Ochrona przed CSRF opierała się wyłącznie na `SameSite` ciasteczka | **naprawione:** middleware odrzuca żądania zapisu z obcej witryny i z poddomen |
| S8 | niska | A05 | Brak `object-src`, `upgrade-insecure-requests`, COOP i CORP | **naprawione** |
| S9 | niska | A09 | Adres odbiorcy e-maila w logach serwera (logi trzyma dostawca hostingu) | **naprawione** |
| S10 | niska | A04 | Odłączenie Kalendarza Google niemożliwe po zmianie `AUTH_SECRET` | **naprawione** |
| S11 | średnia | A05 | **Repozytorium kodu jest publiczne.** Nie zawiera sekretów, ale ujawnia architekturę zabezpieczeń i dokumentację wewnętrzną | **otwarte** — przełączyć na prywatne |
| S12 | średnia | A04 | Kopie dzienne leżą w tej samej bazie; baza na planie free nie ma kopii dostawcy | **otwarte** — płatny plan bazy albo kopie poza serwerem |
| S13 | średnia | A07 | Brak uwierzytelniania dwuskładnikowego | **naprawione 23.12.2026:** weryfikacja dwuetapowa TOTP z kodami zapasowymi; włączyć co najmniej na kontach Administratora i Partnera |
| S14 | niska | A03 | CSP dopuszcza skrypty inline (wymóg Next.js bez nonce) | **zaakceptowane** — CSP z nonce jako dalszy krok |
| S15 | niska | A07 | Limit prób logowania liczony po IP z `X-Forwarded-For` — pierwsza wartość pochodzi od klienta | **zaakceptowane** — niezależny limit na adres e-mail działa zawsze |
| S16 | niska | A06 | 5 podatności w narzędziach budowania (`postcss` w Next.js, `effect` w CLI Prismy). Działają tylko przy budowaniu na naszym kodzie | **zaakceptowane** — naprawa wymaga zmiany wersji głównej (Next 16) |

---

## Co sprawdzono i nie budzi zastrzeżeń

- **Kontrola dostępu (A01).** Uprawnienia czytane z bazy przy każdym żądaniu. Każdy
  identyfikator od klienta przechodzi przez kontrolę dostępu do rekordu. Pola finansowe
  redagowane na granicy odpowiedzi serwera.
- **Kryptografia (A02).** bcrypt z kosztem 12. Tokeny Google szyfrowane AES-256-GCM.
  Linki logowania przechowywane jako skrót SHA-256, jednorazowe i krótkie. Sekret
  harmonogramu porównywany stałoczasowo.
- **Wstrzyknięcia (A03).** Wyłącznie zapytania parametryzowane Prismy, bez surowego SQL.
  CSV chronione przed wstrzyknięciem formuł, iCal escapowany.
- **SSRF (A10).** Serwer łączy się tylko z ustalonymi adresami Google i Resend; rejestry
  publiczne odpytuje przeglądarka.
- **Minimalizacja.** Z Google pobierane tylko e-mail i imię. Zgoda na kalendarz osobna
  od logowania. W e-mailach nie ma danych klientów ani kwot.

---

## Cyberbezpieczeństwo — NIS2 i krajowy system cyberbezpieczeństwa

Doradztwo biznesowe nie jest sektorem wymienionym w załącznikach I i II dyrektywy NIS2,
a obowiązki ustawy o krajowym systemie cyberbezpieczeństwa dotyczą z zasady podmiotów
średnich i dużych z tych sektorów. **Advise You najpewniej nie jest bezpośrednio objęte**
— do potwierdzenia przy znanym zatrudnieniu i obrotach.

Pośrednio wymagania i tak przyjdą: klienci objęci NIS2 muszą zarządzać ryzykiem łańcucha
dostaw (art. 21 ust. 2 lit. d) i mogą pytać dostawców usług o zabezpieczenia. Ten raport,
BEZPIECZENSTWO.md i RODO.md odpowiadają na typowe pytania takich ankiet.

---

## Działania poza kodem — lista kontrolna

| # | Działanie | Kto | Ustalenie |
|---|---|---|---|
| 1 | Przełączyć repozytorium GitHub na prywatne | właściciel repozytorium | S11 |
| 2 | Kopie bazy poza serwerem: płatny plan bazy na Render z kopiami albo regularne pobieranie kopii na zaszyfrowany dysk | zarząd | S12 |
| 3 | Zaakceptować i zarchiwizować umowy powierzenia: Render, Resend, Google Workspace; sprawdzić certyfikację DPF | Administrator danych | R12 |
| 4 | ~~Uzupełnić KRS i NIP w `src/lib/legal.ts`~~ (uzupełnione 23.12.2026), zatwierdzić politykę prywatności | Administrator danych | R1 |
| 5 | Link do polityki: stopka e-maili, umowy z klientami i ekspertami, strona adviseyou.pl, ekran zgody Google OAuth | Administrator danych | R13 |
| 6 | Zatwierdzić RODO.md: rejestr czynności, procedury, osoba odpowiedzialna za naruszenia | Administrator danych | R14 |
| 7 | Decyzja o ocenie skutków (DPIA), z uzasadnieniem | Administrator danych | R15 |
| 8 | Upoważnienia i zobowiązania do poufności dla każdej osoby z kontem | Administrator danych | RODO.md sekcja 7 |
| 9 | Jeśli zespół loguje się kontami Google: ustawić `GOOGLE_WORKSPACE_DOMAIN` na Render — ogranicza logowanie Google do domeny firmy | operacje | S4 |
| 10 | Włączyć weryfikację dwuetapową (wdrożona 23.12) na kontach Administratora i Partnera | każdy z tych użytkowników | S13 |
