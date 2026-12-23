# Dokumentacja RODO — ELEVATE OS

Dokumentacja organizacyjna do platformy ELEVATE OS: rejestr czynności przetwarzania,
podmioty przetwarzające, procedury obsługi żądań i naruszeń oraz wstępna ocena potrzeby
oceny skutków. Opis zabezpieczeń technicznych jest w [BEZPIECZENSTWO.md](BEZPIECZENSTWO.md).

> **Zastrzeżenie.** Dokument przygotowano na podstawie tego, co robi oprogramowanie,
> 07.12.2026. Nie jest opinią prawną. Przed użyciem zatwierdza go osoba odpowiedzialna
> za ochronę danych w Advise You Sp. z o.o. Pola oznaczone **[do uzupełnienia]** wymagają
> danych, których nie ma w systemie.

**Administrator danych:** Advise You spółka z ograniczoną odpowiedzialnością z siedzibą w Poznaniu,
ul. Jana Henryka Dąbrowskiego 75/38, 60-523 Poznań, KRS 0001167883 (Sąd Rejonowy Poznań – Nowe
Miasto i Wilda w Poznaniu, VIII Wydział Gospodarczy KRS), NIP 7812087928, REGON 541495770,
kapitał zakładowy 5 000,00 zł. Kontakt w sprawach danych:
consulting@adviseyou.pl. Wszystkie te dane są w [`src/lib/legal.ts`](src/lib/legal.ts),
skąd czyta je polityka prywatności.

**Inspektor ochrony danych:** niewyznaczony. Art. 37 RODO tego nie wymaga: działalność
nie polega na monitorowaniu osób na dużą skalę ani na przetwarzaniu danych szczególnych
kategorii.

---

## 1. Rejestr czynności przetwarzania (art. 30 ust. 1)

Zwolnienie dla firm do 250 osób (art. 30 ust. 5) **nie obejmuje** ELEVATE OS, bo
przetwarzanie nie jest sporadyczne. Rejestr trzeba prowadzić.

| # | Czynność | Cel i podstawa | Osoby | Dane | Termin usunięcia |
|---|---|---|---|---|---|
| 1 | Konta i dostęp do platformy | organizacja pracy; art. 6 ust. 1 lit. b i f | pracownicy, współpracownicy | imię i nazwisko, e-mail, rola, stanowisko, FTE, stawka, ustawienia | czas współpracy; potem dezaktywacja, anonimizacja na żądanie |
| 2 | Bezpieczeństwo systemu | ochrona systemu i danych; art. 6 ust. 1 lit. f | użytkownicy | e-mail, adres IP, czas i wynik logowania, metadane linków logowania, dziennik operacji (w tym historia zmian zadań), sekret weryfikacji dwuetapowej (zaszyfrowany) i skróty kodów zapasowych | próby logowania 30 dni; linki 30 dni od wygaśnięcia; dziennik 2 lata; sekret i kody do wyłączenia weryfikacji albo anonimizacji konta |
| 3 | Sprzedaż i relacje z klientami | pozyskanie klienta i oferta; art. 6 ust. 1 lit. f | osoby kontaktowe klientów i potencjalnych klientów; klienci prowadzący JDG | imię i nazwisko, stanowisko, e-mail, telefon, poziom decyzyjny, notatki ze spotkań, historia szans | potencjalny klient: przegląd po 2 latach bez aktywności; klient: jak w pkt 4 |
| 4 | Realizacja projektów | wykonanie umowy z klientem; art. 6 ust. 1 lit. b i f | osoby kontaktowe, użytkownicy | zadania, terminy, spotkania, komentarze i notatki (zadań i projektów), harmonogramy, ryzyka | 5 lat od zamknięcia ostatniego projektu klienta, potem przegląd i anonimizacja |
| 5 | Współpraca z ekspertami | wykonanie umowy; art. 6 ust. 1 lit. b i f | eksperci zewnętrzni | imię i nazwisko, specjalizacja, firma, e-mail, telefon, stawka, dostępność, ocena, notatki | czas współpracy, potem anonimizacja na żądanie; dane rozliczeń jak w pkt 6 |
| 6 | Ewidencja czasu i rozliczenia | obowiązki rachunkowe i podatkowe; art. 6 ust. 1 lit. c i f | użytkownicy, klienci prowadzący JDG | wpisy czasu (data, godziny, autor, notatka), wartości umów, dane firmowe klienta | 5 lat od zamknięcia ostatniego projektu |
| 7 | Analiza obłożenia i wyników | planowanie zasobów i rentowności; art. 6 ust. 1 lit. f | użytkownicy | obłożenie w % na osobę, godziny, KPI i OKR | jak źródłowe wpisy czasu; widoczne wyłącznie dla Administratora i Partnera |
| 8 | Synchronizacja z Kalendarzem Google | wygoda pracy, na wniosek użytkownika; art. 6 ust. 1 lit. f | użytkownicy, osoby kontaktowe (jako uczestnicy spotkań) | tytuł, termin i miejsce zadań i spotkań, nazwa klienta | do odłączenia kalendarza; tokeny kasowane od razu |
| 9 | Powiadomienia e-mail | informowanie o zadaniach i logowaniu; art. 6 ust. 1 lit. f | użytkownicy | e-mail, powód powiadomienia, link | przeczytane 30 dni; u dostawcy poczty wg jego retencji |
| 10 | Kopie zapasowe | ciągłość działania; art. 6 ust. 1 lit. f | wszystkie powyższe | pełna zawartość bazy bez tokenów Google, linków logowania i tokenów subskrypcji kalendarza | kopie dzienne 14 dni; ręcznie pobrane — patrz pkt 5.3 |
| 11 | Obsługa żądań RODO | rozliczalność; art. 6 ust. 1 lit. c w zw. z art. 5 ust. 2 i art. 12 | osoby składające żądania | rodzaj żądania, podmiot, daty, kto obsłużył | **[do ustalenia]** — rekomendacja: 3 lata (przedawnienie roszczeń z art. 82) |

**Odbiorcy (wspólni dla wszystkich czynności):** upoważnieni pracownicy w zakresie roli
(Administrator, Partner, Konsultant, Ekspert); podmioty przetwarzające z sekcji 2;
organy publiczne na podstawie przepisów.

**Przekazanie poza EOG:** Render, Resend i Google to podmioty z USA. Podstawa:
EU–US Data Privacy Framework, jeśli dostawca jest certyfikowany, w pozostałym zakresie
standardowe klauzule umowne. Weryfikacja — sekcja 2.

**Środki bezpieczeństwa (art. 32):** [BEZPIECZENSTWO.md](BEZPIECZENSTWO.md), sekcje 1–8.

**Profilowanie i decyzje zautomatyzowane (art. 22):** brak. Status projektu (RAG) i alerty
retencji to podpowiedzi dla człowieka, nie decyzje wobec osób.

---

## 2. Podmioty przetwarzające (art. 28)

| Dostawca | Co przetwarza | Gdzie | Umowa powierzenia | Transfer | Status |
|---|---|---|---|---|---|
| Render Services, Inc. | hosting aplikacji i bazy Postgres — wszystkie dane | Frankfurt (UE) | DPA dostawcy — sprawdzić, czy wchodzi w regulamin automatycznie, czy wymaga podpisu | SCC / DPF | **do potwierdzenia** |
| Resend, Inc. | wysyłka e-maili: adres odbiorcy, treść powiadomienia, link | USA | DPA dostawcy | SCC / DPF | **do potwierdzenia** |
| Google Ireland Ltd / Google LLC | logowanie kontem Google; wydarzenia w Kalendarzu Google | UE i USA | Cloud Data Processing Addendum — akceptowany w konsoli administratora Google Workspace | SCC / DPF | **do potwierdzenia** |

Przy każdym dostawcy zachowaj kopię umowy z datą akceptacji i sprawdź na
dataprivacyframework.gov, czy dostawca ma aktywną certyfikację.

**Kalendarz Google tylko z konta firmowego.** Umowa powierzenia z Google obejmuje konta
Workspace AdviseYou. Wydarzenia z nazwami klientów wysłane do prywatnego konta Gmail
wychodzą poza tę umowę. Zasada dla zespołu: łączymy wyłącznie kalendarz służbowy.

**Nie są podmiotami przetwarzającymi:**
- Wykaz podatników VAT (MF), API KRS (MS) i CEIDG. Przeglądarka wysyła im NIP firmy, żeby
  pobrać jej dane — to zapytania do rejestrów publicznych.
- GitHub. Przechowuje wyłącznie kod; dane w pliku `prisma/seed.ts` są fikcyjne.

---

## 3. Obowiązek informacyjny

| Kto | Jak dowiaduje się o przetwarzaniu | Kiedy |
|---|---|---|
| Użytkownicy | klauzula pod logowaniem + polityka pod `/polityka-prywatnosci` | przy pierwszym logowaniu |
| Osoby kontaktowe klientów | **[do wdrożenia]** link do polityki w stopce e-maili AdviseYou i w umowach z klientami | przy pierwszym kontakcie, najpóźniej w ciągu miesiąca od pozyskania danych (art. 14 ust. 3) |
| Eksperci zewnętrzni | **[do wdrożenia]** klauzula w umowie o współpracę z linkiem do polityki | przy zawarciu umowy |

Polityka jest dostępna publicznie, bez logowania. Najprościej opublikować ją też na
adviseyou.pl, choćby jako link, i podać adres na ekranie zgody Google OAuth (Google Cloud
Console → OAuth consent screen → Privacy policy link).

**Zmiana polityki:** zaktualizuj `policyVersion` i `policyDate` w
[`legal.ts`](src/lib/legal.ts). Okresy retencji polityka czyta z
[`retention.ts`](src/lib/retention.ts) — zmiana stałej zmienia jednocześnie tekst
i działanie systemu.

---

## 4. Obsługa żądań osób (art. 12, 15–22)

**Kanał:** consulting@adviseyou.pl. Żądanie złożone innym kanałem (telefon, LinkedIn)
też jest ważne — przekaż je na ten adres.

**Termin:** miesiąc od otrzymania. Przy dużej złożoności można przedłużyć o dwa miesiące,
ale o przedłużeniu i jego przyczynie trzeba poinformować w ciągu pierwszego miesiąca.

**Tożsamość:** odpowiadaj na adres e-mail, który jest w systemie przy tej osobie. Gdy
żądanie przychodzi z innego adresu, potwierdź tożsamość znanym kanałem, zanim wydasz dane.

### Krok po kroku

| Żądanie | Gdzie w systemie | Uwagi |
|---|---|---|
| Dostęp, kopia danych, przeniesienie (art. 15, 20) | pracownik: sam, w Usprawnienia → Twoje dane i prywatność. Pozostali: Administracja → RODO → rodzaj podmiotu i osoba → eksport | plik JSON wysyłaj zaszyfrowany (archiwum z hasłem; hasło innym kanałem). Plik zawiera dane osobowe — nie zostawiaj go w Pobranych |
| Sprostowanie (art. 16) | zwykła edycja rekordu | — |
| Usunięcie (art. 17) | Administracja → RODO → rodzaj podmiotu i osoba → anonimizacja | najpierw sprawdź wyjątki z art. 17 ust. 3: dane do rozliczeń trzymamy przez okres z przepisów rachunkowych. Wtedy anonimizujesz osobę kontaktową, nie klienta. Kopie dzienne z tymi danymi znikną po 14 dniach — powiedz o tym osobie |
| Sprzeciw (art. 21) | anonimizacja osoby kontaktowej | sprzeciw wobec przetwarzania w celach marketingowych uwzględniasz zawsze |
| Ograniczenie (art. 18) | brak funkcji w systemie | na czas rozpatrzenia dopisz adnotację w notatkach rekordu i nie używaj danych; eksperta można dezaktywować |

### Udokumentowanie

Eksport i anonimizacja zapisują się w rejestrze żądań automatycznie (Administracja → RODO
oraz dziennik audytu). Sprostowanie, ograniczenie i **odmowę** zapisz w rejestrze
prowadzonym poza systemem: data, osoba, żądanie, decyzja, uzasadnienie.

Odmowa zawsze idzie na piśmie, z uzasadnieniem i pouczeniem o prawie skargi do Prezesa
UODO.

---

## 5. Naruszenia ochrony danych (art. 33 i 34)

### 5.1 Co jest naruszeniem

Każde zdarzenie, w którym dane mogły trafić do niepowołanej osoby, zostać zmienione albo
utracone. Przykłady w kontekście ELEVATE OS:

- ktoś zalogował się na cudze konto albo hasło trafiło do osoby trzeciej,
- eksport RODO albo kopia zapasowa wysłana do złego adresata lub zgubiona razem z laptopem,
- wyciek `DATABASE_URL`, `AUTH_SECRET` albo klucza API dostawcy,
- utrata bazy bez możliwości odtworzenia,
- zrzut ekranu z danymi klienta wysłany poza firmę.

### 5.2 Postępowanie

| Kiedy | Kto | Co |
|---|---|---|
| natychmiast | osoba, która zauważyła | zgłasza na consulting@adviseyou.pl i telefonicznie **[do uzupełnienia: osoba odpowiedzialna]** |
| w ciągu kilku godzin | Administrator systemu | ogranicza skutki — tabela 5.3 |
| do 72 h od stwierdzenia | osoba odpowiedzialna | ocena ryzyka; jeśli naruszenie może skutkować ryzykiem dla osób, zgłoszenie do Prezesa UODO (formularz na uodo.gov.pl). Brak kompletu informacji nie zwalnia z terminu — można je uzupełniać |
| bez zbędnej zwłoki | osoba odpowiedzialna | przy **wysokim** ryzyku zawiadomienie osób, których dane dotyczą (art. 34) |
| zawsze | osoba odpowiedzialna | wpis do rejestru naruszeń (5.4) — **także gdy zgłoszenia nie było** |

### 5.3 Ograniczanie skutków — kroki techniczne

| Sytuacja | Działanie |
|---|---|
| Przejęte konto | Administracja → Konta i role: dezaktywacja albo nowe hasło. Oba kroki natychmiast unieważniają wszystkie sesje tego konta |
| Podejrzenie przejęcia wielu sesji | rotacja `AUTH_SECRET` (5.5) — wylogowuje wszystkich |
| Wyciek `DATABASE_URL` | Render → baza → zmiana hasła; nowy adres w zmiennej środowiskowej usługi |
| Wyciek klucza dostawcy | nowy `RESEND_API_KEY`, `GOOGLE_CLIENT_SECRET` albo `CRON_SECRET` w panelu dostawcy i w Render |
| Wyciek linku subskrypcji kalendarza | Administracja → Platforma → „Unieważnij i wygeneruj nowy” — stary przestaje działać |
| Ustalenie zakresu | kto, co i kiedy: tabela `dziennik_audytu` (panel Administracja → Dziennik audytu pokazuje tylko 30 ostatnich operacji). Próby logowania z adresami IP (`proby_logowania`) retencja usuwa po 30 dniach — **zabezpiecz je od razu** |

### 5.4 Rejestr naruszeń (art. 33 ust. 5) — wzór

| Pole | Treść |
|---|---|
| Nr i data wpisu | |
| Data naruszenia / data stwierdzenia | |
| Opis zdarzenia | |
| Kategorie i przybliżona liczba osób | |
| Kategorie i przybliżona liczba rekordów | |
| Możliwe konsekwencje dla osób | |
| Ocena ryzyka (brak / ryzyko / wysokie) i uzasadnienie | |
| Podjęte środki zaradcze | |
| Zgłoszenie do UODO: tak/nie, data, numer; jeśli nie — dlaczego | |
| Zawiadomienie osób: tak/nie, data, forma; jeśli nie — dlaczego | |

### 5.5 Rotacja `AUTH_SECRET`

`AUTH_SECRET` podpisuje sesje i jest źródłem klucza, którym szyfrowane są tokeny Google.
Jego zmiana:

- wylogowuje wszystkich — każdy loguje się ponownie,
- unieważnia tokeny Google: każda osoba z połączonym kalendarzem odłącza go i łączy
  ponownie (Usprawnienia → Kalendarz Google). Odłączenie działa także wtedy, gdy tokenu
  nie da się już odszyfrować,
- **nie** unieważnia linków logowania z e-maili ani linków subskrypcji kalendarza — nie
  zależą od tego sekretu.

Procedura:

1. Wygeneruj nowy sekret: `openssl rand -base64 33`.
2. Render → usługa → Environment → `AUTH_SECRET` → zapisz. Usługa uruchomi się ponownie.
3. Przy podejrzeniu wycieku także unieważnij niewykorzystane linki logowania:
   `DELETE FROM tokeny_logowania WHERE "usedAt" IS NULL;`. Każdy prosi wtedy o nowy link.
4. Poinformuj zespół o ponownym logowaniu i ponownym połączeniu kalendarzy.
5. Wpisz rotację do rejestru naruszeń, jeśli powodem było naruszenie.

---

## 6. Ocena skutków dla ochrony danych (art. 35) — wstępna analiza

Kryteria z wytycznych EROD (WP248) i wykazu Prezesa UODO z 2019 r.:

| Kryterium | Czy występuje | Komentarz |
|---|---|---|
| Ocena lub punktacja osób | **częściowo** | obłożenie na osobę i ocena ekspertów; widoczne tylko dla Administratora i Partnera |
| Decyzje zautomatyzowane o skutku prawnym | nie | — |
| Systematyczne monitorowanie | nie | ewidencję czasu wpisuje sam pracownik; brak lokalizacji i śledzenia aktywności |
| Dane szczególnych kategorii lub karne | nie | pola tekstowe (notatki) nie powinny ich zawierać — zasada dla zespołu |
| Duża skala | nie | dziesiątki użytkowników, setki kontaktów |
| Łączenie zbiorów danych | nie | pobieranie danych firm z rejestrów publicznych po NIP |
| Osoby szczególnie wrażliwe | **tak** | pracownicy — nierównowaga sił wobec pracodawcy |
| Nowe technologie | nie | — |
| Przetwarzanie uniemożliwiające korzystanie z praw lub usługi | nie | — |

**Wynik:** spełnione dwa kryteria, w tym jedno częściowo. Wytyczne wskazują, że dwa
kryteria zwykle oznaczają potrzebę oceny skutków. Przemawia przeciw temu mała skala
i to, że wskaźniki obłożenia służą planowaniu, nie ocenie pracowniczej.

**Rekomendacja:** decyzję podejmuje Administrator danych i zapisuje ją z uzasadnieniem.
Jeśli wskaźniki obłożenia mają wpływać na wynagrodzenie albo oceny okresowe, ocena skutków
jest potrzebna.

---

## 7. Upoważnienia i poufność (art. 29, art. 32 ust. 4)

- Każda osoba z kontem w ELEVATE OS przetwarza dane wyłącznie na polecenie
  Administratora danych. Potrzebuje pisemnego upoważnienia i zobowiązania do zachowania
  poufności, także po zakończeniu współpracy — także współpracownik B2B i ekspert
  z kontem.
- Zakres upoważnienia wyznacza rola w systemie ([`rbac.ts`](src/lib/rbac.ts)). Od grudnia
  2026 konsultant ma CRM zawężony do swoich klientów i szans. Przetwarza tam dane osób
  kontaktowych tych klientów, więc upoważnienie konsultanta musi obejmować CRM.
  Aktualna lista upoważnionych = lista aktywnych kont w Administracja → Konta i role.
- **Odejście z firmy, tego samego dnia:** dezaktywacja konta w ELEVATE OS i usunięcie
  albo zawieszenie konta Google Workspace. Samo usunięcie konta Workspace nie wystarcza —
  konto w ELEVATE może mieć hasło.
- Pobrane kopie zapasowe i eksporty RODO trzymaj wyłącznie na zaszyfrowanym dysku
  (FileVault / BitLocker) i usuwaj, gdy przestaną być potrzebne.

---

## 8. Przegląd okresowy

Raz w roku, i po każdej istotnej zmianie systemu:

- przejrzyj ten rejestr i listę podmiotów przetwarzających,
- przejrzyj listę aktywnych kont i ich ról,
- rozpatrz listy „przeterminowani klienci" i „potencjalni klienci do przeglądu"
  w Administracja → RODO,
- sprawdź, że polityka prywatności odpowiada rzeczywistości, i podbij jej wersję.
