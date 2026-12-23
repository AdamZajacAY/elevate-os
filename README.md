# ELEVATE OS

Platforma pracy projektowej, finansów operacyjnych i relacji z klientami zespołu doradczego
**AdviseYou**. Zbudowana wokół metody **Explore → Engineer → Execute → Elevate**.

Wdrożenie prowadzone wg specyfikacji funkcjonalnej v1.0 (artefakt `ELEVATE OS`).
Stan bieżący: **cały zakres specyfikacji wdrożony** — pięć faz roadmapy plus integracje
i wymagania operacyjne z sekcji 09 i 10 (kalendarz, poczta, Google OAuth, kopie zapasowe,
harmonogram skanu powiadomień).

---

## Uruchomienie lokalne

Wymagany **Postgres** — także lokalnie. SQLite nie jest już wspierany: `contains` ignoruje
w nim wielkość liter, w Postgresie nie, więc wyszukiwarka klientów zachowywałaby się inaczej
lokalnie niż na produkcji, i to bez żadnego błędu, który by o tym powiedział.

```bash
brew install postgresql@16 && brew services start postgresql@16
createdb elevate_os

cp .env.example .env      # ustaw DATABASE_URL na swojego użytkownika systemowego
npm install
npm run db:deploy         # zastosowanie migracji
npm run db:seed           # dane demonstracyjne AdviseYou
npm run dev               # http://localhost:3002
```

> **Uwaga o ścieżce.** Katalog projektu zawiera dwukropek (`TODO:CRM_AY`), który npm traktuje
> jako separator `PATH` — dlatego skrypty w `package.json` wołają binaria wprost przez `node`
> (`node ./node_modules/next/dist/bin/next dev`), a nie przez `node_modules/.bin`. `npx` w tym
> katalogu **nie zadziała**. Zmiana nazwy katalogu na `TODO-CRM_AY` usunęłaby ten wyjątek.

`npm run dev` robi najpierw dzisiejszą kopię zapasową bazy (jeśli jeszcze jej nie ma), potem
startuje serwer. Samą kopię wywołasz przez `npm run backup`.

---

## Wdrożenie na Render

Konfiguracja jest w [`render.yaml`](render.yaml) — blueprint tworzy usługę web i bazę Postgres.

**Co robi Render sam:** podstawia `DATABASE_URL`, generuje `AUTH_SECRET` i `CRON_SECRET`,
ustawia `AUTH_URL` na publiczny adres usługi. Przy każdym wdrożeniu `npm run start` najpierw
dokłada migracje (`prisma migrate deploy`), potem podnosi serwer.

**Co musisz zrobić sam:** utworzyć pierwsze konto administratora — świeża baza jest pusta,
a logowanie hasłem wymaga istniejącego konta. W Render → **Shell**:

```bash
ADMIN_EMAIL=adam@adviseyou.pl ADMIN_PASSWORD='dlugie-haslo-min-10-znakow' \
  ADMIN_NAME='Adam Zając' npm run db:bootstrap
```

Skrypt jest idempotentny — na istniejącym koncie podnosi rolę do Administratora i ustawia
nowe hasło, zamiast tworzyć duplikat. Po zalogowaniu zmień hasło i zakładaj kolejne konta
z panelu administracyjnego.

Zmiennych `AUTH_SECRET`, `CRON_SECRET`, `DATABASE_URL` i `AUTH_URL` nie ustawiasz —
Render robi to sam (patrz `render.yaml`).

### Ograniczenia planu darmowego

| Rzecz | Plan free | Co z tym zrobić |
|---|---|---|
| Baza Postgres | kasowana po 30 dniach, **bez kopii zapasowych** | plan `starter` przed wprowadzeniem prawdziwych danych |
| Usługa web | usypia po 15 min bezczynności, zimny start ~30 s | plan `starter` |
| Zadania cron | niedostępne | do tego czasu Administrator uruchamia skan i sprzątanie z panelu |
| Dysk | efemeryczny — znika przy wdrożeniu | kopie dzienne leżą w bazie; poza serwer trafiają, gdy pobierzesz je z panelu |

### Kopie zapasowe po migracji

Na SQLite robiliśmy `VACUUM INTO`. Na Postgresie kopia to **zrzut logiczny wszystkich tabel
w JSON**, robiony przez Prismę — bez zależności od `pg_dump`, którego obraz Rendera nie ma.
Raz dziennie powstaje sama i leży w bazie 14 dni (szczegóły w sekcji „Kopie zapasowe” niżej).
To uzupełnienie kopii zarządzanych przez Render, nie ich zamiennik — kopia w tej samej bazie
nie przetrwa utraty bazy (na planie free: skasowania po 30 dniach).

---

### Konta demonstracyjne

| E-mail | Rola | Hasło |
|---|---|---|
| `admin@adviseyou.pl` | Administrator | `Admin2026!` |
| `partner@adviseyou.pl` | Partner / Zarząd | `Haslo2026!` |
| `konsultant@adviseyou.pl` | Konsultant | `Haslo2026!` |
| `konsultant2@adviseyou.pl` | Konsultant | `Haslo2026!` |

Zaloguj się jako partner i jako konsultant obok siebie — różnica w widoczności pól finansowych
i zakresie projektów jest natychmiast widoczna.

Te hasła są publiczne (repozytorium jest publiczne), więc **na produkcji nie logują**
(`NODE_ENV=production`) i nie da się ich nigdzie ustawić — patrz
[BEZPIECZENSTWO.md](BEZPIECZENSTWO.md), sekcja 2. Seed jest wyłącznie do pracy lokalnej.

---

## Stos

Next.js 15 (App Router) · React 19 · Prisma 7 · PostgreSQL 16 · NextAuth v5 · Tailwind 4 · Zod 4.

Baza to Postgres lokalnie i na produkcji (od września 2026; wcześniej SQLite). Schemat nadal
nie używa enumów Prismy — wartości słownikowe są tekstem, walidowanym w Zod.

---

## Co jest wdrożone

### Model danych (spec 08)
25 modeli w [`prisma/schema.prisma`](prisma/schema.prisma), z polskimi nazwami tabel przez `@@map`.
Pokrywa wszystkie encje ze specyfikacji: CRM, praca projektowa, zespół, status i ryzyko,
współpraca, konfiguracja. Encje faz 2–4 istnieją w bazie, ale nie mają jeszcze ekranów.

### Uprawnienia i redakcja finansowa (spec 04, 06)
- **[`src/lib/rbac.ts`](src/lib/rbac.ts)** — dostęp do modułów, prawo zapisu, zawężanie
  widoczności projektów (`projectScopeWhere`).
- **[`src/lib/redact.ts`](src/lib/redact.ts)** — pola finansowe zerowane **na granicy odpowiedzi
  serwera**, nie ukrywane w komponencie. Konsultant nie dostaje tych wartości nawet
  w surowej odpowiedzi API.
- **[`src/server/session.ts`](src/server/session.ts)** — uprawnienia czytane świeżo z bazy przy
  każdym żądaniu, więc dezaktywacja konta działa natychmiast, bez czekania na wygaśnięcie tokenu.

Zweryfikowane na działającym serwerze: partner widzi 4 projekty z kwotami, konsultant — 3 projekty
z `contractValue: null`; próba założenia projektu przez konsultanta kończy się `403`.

### Praca projektowa (spec 03)
- Lista projektów z filtrami w URL, karta projektu, formularz zakładania.
- **Checklista instancjonowana automatycznie** z szablonu typu usługi w chwili założenia projektu
  ([`src/server/services/checklist.ts`](src/server/services/checklist.ts)) — sześć szablonów
  w seedzie, 38 pozycji łącznie.
- Zadania w trzech widokach: **Kanban**, **Lista**, **Moje zadania**, ze zmianą statusu wprost
  na tablicy (optymistyczną, z cofnięciem przy odmowie serwera). Na tablicy kartę przesuwa się
  przeciągnięciem do innej kolumny, strzałkami ‹ › do sąsiedniej (działają też na telefonie) albo
  listą statusów. Checkbox na karcie i w liście zamyka zadanie; odznaczenie przywraca status
  sprzed zamknięcia. Szybkie kliknięcia idą do serwera po kolei, a spóźnione odświeżenie
  strony nie cofa karty.
- **Harmonogram wieloprojektowy** (Gantt) — etapy wszystkich widocznych projektów na wspólnej osi,
  z linią dnia dzisiejszego i kamieniami milowymi jako rombami.
- Rejestr ryzyk i kamieni milowych na karcie projektu.

### Status RAG (spec 03)
Liczony automatycznie, nie ustawiany ręcznie ([`src/server/services/rag.ts`](src/server/services/rag.ts)):

| Status | Warunek |
|---|---|
| **RED** | projekt po terminie końcowym · zadanie przeterminowane > 7 dni · otwarte ryzyko wysoki wpływ + wysokie prawdopodobieństwo |
| **AMBER** | jakiekolwiek zadanie lub kamień milowy po terminie · otwarte ryzyko wysokiego wpływu |
| **GREEN** | pozostałe |

Przeliczany po każdej zmianie zadania, terminu projektu i ryzyka.

### CRM (spec 05) — Faza 2
- Kartoteka klientów z segmentem, statusem współpracy i przypomnieniem o kliencie bez kontaktu
  ponad 30 dni.
- Kontakty z poziomem decyzyjnym; kontakt główny jest jeden — ustawienie nowego zdejmuje flagę
  z poprzedniego w tej samej transakcji.
- **Pipeline na fazach Elevate**, nie na generycznym lead/opportunity/won: Lead → Oferta ·
  Explore · Engineer/Execute · Elevate (stała opieka).
- **Konwersja szansy w projekt** ([`convert/route.ts`](src/app/api/opportunities/[id]/convert/route.ts)) —
  projekt dziedziczy klienta i wycenę, etap pipeline'u przekłada się na fazę projektu, klient
  awansuje z PROSPEKT na AKTYWNY, checklista powstaje sama. Kontakty **nie** są kopiowane:
  wiszą przy kliencie, a projekt na niego wskazuje — kopia zrobiłaby drugie źródło prawdy.
  Ponowna konwersja tej samej szansy kończy się `409`. Od grudnia 2026 projekt zakłada samo
  zamknięcie szansy na Zakup (sekcja niżej); ręczna konwersja zostaje dla starszych wygranych.
- **Przesuwanie szans w pipeline** (grudzień 2026) — jak na tablicy zadań: przeciągnięcie karty
  do innej kolumny, strzałki ‹ › do sąsiedniego etapu (działają też na telefonie) albo lista
  etapów. Zmiana jest optymistyczna, szybkie kliknięcia idą do serwera po kolei, a odmowa
  serwera cofa tylko tę jedną kartę z komunikatem. Kolumny Zakup i Odmowa nie przyjmują karty
  wprost: upuszczenie na nie (albo › z ostatniego otwartego etapu) otwiera okno rozstrzygnięcia
  z wybranym wynikiem, bo Zakup zakłada projekt i wymaga potwierdzenia. Zamkniętych szans nie
  da się przesuwać. Konsultant przesuwa tylko szanse, którymi zarządza.
- Karta klienta z pełną historią współpracy: kontakty, szanse, wszystkie projekty w czasie.

### Zakup zakłada projekt do uzupełnienia — poza specyfikacją v1.0 (grudzień 2026)
Zamknięcie szansy na **Zakup** (okno „Rozstrzygnij”) w tej samej transakcji zakłada projekt
([`close/route.ts`](src/app/api/opportunities/[id]/close/route.ts)). Status projektu to
**Planowany**, a flaga `Project.needsSetup` (migracja `12_projekt_do_uzupelnienia`) oznacza go
jako „do uzupełnienia”.

- **Z szansy i karty klienta przechodzą:** nazwa, klient, typ usługi, wycena jako wycena
  i wartość umowy, notatki jako opis. Klient awansuje z Prospektu na Aktywnego, a checklista
  powstaje z szablonu typu usługi.
- **Opiekun projektu** to opiekun szansy, a gdy go brak albo jego konto jest nieaktywne —
  opiekun klienta, w ostateczności osoba zamykająca. Opiekun dostaje powiadomienie
  „Nowy projekt”, chyba że sam zamknął szansę.
- **Typ usługi:** jeśli szansa go nie ma, okno prosi o niego, bo od niego zależy checklista.
  Wybrany typ trafia też na szansę, żeby analiza sprzedaży w Cele i KPI go nie zgubiła.
- **Terminy, budżet i zespół zostają puste świadomie.** Oczekiwana data zamknięcia szansy
  to data decyzji klienta, a nie koniec projektu.
- **Lista Projekty** ma sekcję „Do uzupełnienia” niezależną od filtrów. Każda pozycja pokazuje,
  czego brakuje (`projectSetupGaps` w [`projectSetup.ts`](src/lib/projectSetup.ts)).
- **Karta projektu** ma baner z danymi z CRM czytanymi na żywo: kto prowadził sprzedaż, kanał,
  czynniki zakupu, komentarz, status umowy i NDA, a kontakt u klienta dla osób, które tego
  klienta widzą w CRM. Kontakt nie jest kopiowany; konsultant zobaczy go tylko przy swoim
  kliencie.
- **Flagę gasi przycisk „Uzupełnione”**, dostępny dla opiekuna projektu i Administratora.
  Samo wypełnienie pól jej nie gasi: niektóre projekty nie mają daty końca, a skład zespołu
  nie jest polem formularza.
- **Szansy nie zamyka zwykła edycja.** `PATCH /api/opportunities/[id]` odrzuca status
  WON/LOST i etapy Zakup/Odmowa (422), bo ominąłby czynniki decyzji i założenie projektu.
  Dwa równoczesne zamknięcia tej samej szansy dają jedno 200 i jedno 409, a projekt powstaje
  tylko jeden.

### Umowa i NDA na karcie klienta — poza specyfikacją v1.0 (grudzień 2026)
Dwa statusy w nagłówku karty klienta: **Umowa** i **NDA**, każdy Tak / Nie / W trakcie
(`Client.contractStatus`, `Client.ndaStatus`, migracja `11_umowa_nda`). Dotychczasowi klienci
startują jako „nie ustalono” (null), a nie „Nie”, żeby nie udawać wiedzy, której system nie ma.

Zmienić je może **opiekun klienta albo Administrator** (`canEditClientAgreements` w
[`rbac.ts`](src/lib/rbac.ts)). Partner, który nie jest opiekunem, widzi statusy tylko do
odczytu. Trasa `PATCH /api/clients/[id]` odrzuca zmianę z kodem 403, także gdy ktoś w tym
samym żądaniu próbuje wpisać siebie jako opiekuna — liczy się opiekun sprzed zmiany. Statusy
są poza formularzem „Edytuj”, więc edycja pozostałych danych klienta działa dla każdego
z dostępem do CRM jak dotąd.

### CRM dla konsultanta — poza specyfikacją v1.0 (grudzień 2026)
Konsultant ma moduł CRM, ale tylko **swoją sprzedaż**. Reguły są w
[`rbac.ts`](src/lib/rbac.ts), sprawdzenia rekordów w [`access.ts`](src/server/access.ts).

- **Widzi** klientów, których jest opiekunem, oraz klientów, u których prowadzi szansę
  (`clientScopeWhere`). Widzi też szanse, które prowadzi, i wszystkie szanse przy swoich
  klientach (`opportunityScopeWhere`). Cudzy klient i cudza szansa dają 404, a nie 403,
  więc nie widać nawet, że istnieją.
- **Zakłada** klientów i szanse zawsze na siebie. Opiekuna klienta i szansy zmienia
  Partner albo Administrator (`canAssignCrmOwner`), więc konsultant nie odda swojej
  sprzedaży i nie przejmie cudzej.
- **Prowadzi** swoich klientów: edytuje dane, kontakty i statusy umowy i NDA. Swoje szanse
  przesuwa po etapach, edytuje i rozstrzyga; Zakup zakłada projekt jak u Partnera.
  Zakłada też zadania, spotkania i calle przy swoich klientach i szansach.
- **Cudzy klient widoczny przez szansę** jest tylko do odczytu. Konsultant prowadzi przy
  nim swoją szansę i zadania przy niej, a z notatek ze spotkań widzi tylko własne.
- **Wycena szansy:** konsultant widzi i wpisuje wartość szans, które prowadzi
  (`redactOpportunity` w [`redact.ts`](src/lib/redact.ts)). Budżety, marże i wartości
  projektów zostają dla niego zredagowane, a moduły Finanse oraz Cele i KPI zostają zamknięte.
- **Bez zmian:** usuwanie klientów i szans (Administrator), ręczna konwersja w projekt
  (Partner, Administrator), zmiana wykonawcy zadania CRM (Administrator), operacje RODO
  (Administrator).
- **Przypomnienie o ciszy u klienta** trafia też do konsultanta, który jest opiekunem klienta.
- **Notatki ze spotkań:** przy okazji zamknięta luka — notatkę dało się dopisać do dowolnego
  projektu albo klienta po samym identyfikatorze. Teraz trzeba go widzieć.

### Zadania sprzedażowe w CRM — poza specyfikacją v1.0 (listopad 2026)
Zadanie należy do **projektu albo klienta** (opcjonalnie konkretnej szansy) — pilnuje tego
ograniczenie `CHECK` w migracji `5_zadania_crm`, bo Prisma nie wyraża go w schemacie. To ten sam
rekord `Task`: zadanie z karty klienta jest na tablicy **Zadania** (filtr „Sprzedaż (CRM)”) i
w **Moich zadaniach** wykonawcy oraz współpracowników — nie ma drugiej listy.

- **Wykonawca ustawia się sam** ([`src/lib/tasks.ts`](src/lib/tasks.ts)): opiekun szansy, potem
  opiekun klienta (nowe pole `Client.ownerId`, domyślnie osoba zakładająca klienta), a bez nich —
  autor zadania. Bez uprawnień administratora można wybrać tylko siebie albo opiekuna.
- **Zmianę wykonawcy zadania sprzedażowego robi Administrator.** W zadaniach projektowych bez
  zmian — opiekun projektu albo obecny wykonawca. Reguły uprawnień są w jednym miejscu:
  `taskPermissions` w [`src/server/access.ts`](src/server/access.ts).
- **Współpracownicy** (`TaskCollaborator`) — dokłada ich wykonawca, autor, opiekun projektu
  albo Administrator/Partner; każdy może sam zrezygnować. Współpracownik widzi zadanie w „Moich
  zadaniach”, komentuje i zmienia status, ale nie przejmuje odpowiedzialności. Przy zadaniu
  projektowym dostaje ten sam wgląd w projekt co wykonawca (`projectScopeWhere`).
- **Konsultant** widzi zadania sprzedażowe przy swoich klientach i szansach oraz każde
  przypisane do niego (albo z nim jako współpracownikiem). Klient spoza jego zakresu jest
  pokazany samą nazwą, bez linku.
- Na zadaniu sprzedażowym **nie rejestruje się czasu** — wpis czasu jest kosztem projektu
  (rentowność). Terminowość w Finansach liczy tylko zadania projektowe; wskaźnik KPI
  „Terminowość zadań” obejmuje oba rodzaje (bez spotkań i calli — patrz niżej).
- Punkt notatki ze spotkania z klientem może trafić do projektu **albo** jako zadanie CRM
  u tego klienta.
- **Po terminie = czerwone podświetlenie** wiersza/karty (klasy `task-overdue` w
  `globals.css`) zawsze z etykietą „po terminie · N dni” — na tablicy, w liście, w Moich
  zadaniach, na pulpicie, karcie projektu, karcie klienta i w pipeline (licznik na szansie).
  Termin „dziś” jeszcze nie jest po terminie.

### Spotkania, calle i terminy od–do — poza specyfikacją v1.0 (listopad 2026)
Spotkanie i call to **rodzaj zadania** (`Task.kind`: `TASK` | `MEETING` | `CALL`, migracja
`6_spotkania_calle`), nie osobny moduł — dzięki temu trafiają do tych samych list, „Moich zadań”,
filtrów, powiadomień i czerwonego wyróżnienia po terminie.

- **Termin od–do**: `startAt` („od”) + `dueDate` („do” / termin / koniec spotkania) + `hasTime`.
  Bez godzin zapisuje się sam dzień (północ UTC dnia w strefie Europe/Warsaw — API normalizuje).
  Spotkanie i call zawsze mają datę; „od” nie może być po „do” — pilnują tego API (422) i
  ograniczenia `CHECK` w bazie. Wspólne reguły w [`src/lib/tasks.ts`](src/lib/tasks.ts)
  (`timingError`, `formatWhen`, `whenParts`), pola formularza w
  [`TaskTimingFields.tsx`](src/components/tasks/TaskTimingFields.tsx).
- **Strefa czasowa**: daty i godziny formatuje się jawnie w `Europe/Warsaw`
  ([`src/lib/format.ts`](src/lib/format.ts)) — serwer na Renderze działa w UTC i bez tego
  spotkanie o 10:00 pokazywałby jako 9:00. Liczenie dni do terminu też idzie w tej strefie.
- **Z kim i gdzie**: osoba kontaktowa klienta (`contactId`, tylko zadania CRM, kontakt musi
  należeć do tego klienta i nie być zanonimizowany) oraz miejsce / link / numer (`location`).
  Konsultant prowadzący call widzi dane swojej osoby kontaktowej, ale listę kontaktów klienta
  (zmiana „z kim”) tylko ktoś z dostępem do CRM.
- **Odbyte spotkanie lub call = kontakt z klientem**: odhaczenie (albo dodanie od razu jako
  „już się odbyło”) przesuwa `Client.lastContactAt` — tylko do przodu, nigdy w przyszłość.
- **Kalendarz**: spotkania i calle, w których ktoś uczestniczy (prowadzący albo uczestnik
  z zespołu), są w jego feedzie iCal i synchronizacji Google — z godzinami od–do i miejscem.
  Celowo nie „wszystko, co widzi” — kalendarz Administratora nie jest kalendarzem całej firmy.
- Spotkania i calle **nie liczą się do terminowości** (KPI, Finanse, pulpit) — spotkanie
  odhaczone dzień później to nie spóźniona dostawa.

### Zadania, spotkania i calle cykliczne — poza specyfikacją v1.0 (grudzień 2026)
Pole „Powtarzaj” w oknach nowego zadania (projekt) i nowego zadania / spotkania / callu (CRM):
codziennie, w dni robocze, co tydzień, co 2 tygodnie, co miesiąc albo niestandardowo (odstęp,
dni tygodnia), z końcem: bez końca, do dnia albo po liczbie wystąpień. Reguła liczy się od dnia
pierwszego terminu, w czasie polskim — call o 10:00 zostaje o 10:00 po zmianie czasu.

- **Każde wystąpienie to zwykłe zadanie** (`Task.seriesId`), a seria (`TaskSeries`, tabela
  `serie_zadan`, migracja `8_zadania_cykliczne`) trzyma tylko regułę i to, do którego dnia
  wystąpienia już powstały. Dzięki temu wystąpienie działa wszędzie jak każde zadanie: listy,
  „Moje zadania”, wyróżnienie po terminie, komentarze, powiadomienia, iCal, Google.
- **Wystąpienia powstają z wyprzedzeniem** — do tygodnia (codziennie), 5 tygodni (co tydzień)
  albo 2 miesięcy (co miesiąc), najwyżej 10 naprzód i zawsze co najmniej jedno nadchodzące.
  Dalsze dochodzą same: przy wejściu do aplikacji (po odpowiedzi, najwyżej raz na 10 minut),
  przy odpytaniu feedu iCal, synchronizacji Google i skanie harmonogramu — plan darmowy Rendera
  nie ma crona, więc zwykły ruch jest harmonogramem. Dni minięte bez nikogo w aplikacji nie
  powstają wstecz jako zaległe.
- **Nowe wystąpienie to kopia ostatniego**, które nie jest wyjątkiem: tytuł, opis, prowadzący,
  uczestnicy, miejsce, osoba kontaktowa, godzina i długość. Status zawsze „Do zrobienia”.
  Nieaktywne konto nie dostaje nowych wystąpień — w CRM przejmuje je opiekun szansy, opiekun
  klienta albo autor serii. Seria zamkniętego projektu albo zanonimizowanego klienta się kończy.
- **Edycja „tylko to” / „to i kolejne”**: „tylko to” robi z wystąpienia wyjątek (generator nie
  weźmie go za wzór); „to i kolejne” przenosi dane i godzinę na późniejsze niezamknięte
  wystąpienia — ich dni zostają według reguły, status zmienia się tylko w edytowanym. Samo
  odhaczenie albo zapis formularza bez zmian wyjątku nie robi. Uczestników da się dodać
  i odpiąć także „w kolejnych wystąpieniach” (domyślnie zaznaczone przy serii).
- **Usuwanie**: „tylko to” zostawia resztę serii, a usunięte wystąpienie nie wraca (generator
  idzie tylko do przodu). „To i kolejne” oraz „Zakończ powtarzanie po tym wystąpieniu” usuwają
  późniejsze niezamknięte wystąpienia i kończą serię; zamknięte zostają jako historia.
  Uprawnienie jak do usuwania zadania.
- **Listy nie puchną**: tablica zadań, karta klienta i pulpit pokazują z każdej serii zaległe
  wystąpienia i najbliższe nadchodzące; dalsze są pod przyciskiem „Pokaż dalsze wystąpienia
  serii” (tablica) albo jako „+N zaplanowane dalej” (karta klienta).
- Dwa równoległe uzupełnienia nie dublują wystąpień: przesunięcie „wygenerowano do” idzie
  warunkowo w tej samej transakcji co zapis wystąpień.
- Reguły bazy (`CHECK`): częstotliwość z listy, odstęp 1–52, koniec datą albo liczbą (nie oba,
  liczba ≥ 2), koniec nie przed początkiem, wystąpienie serii zawsze ma termin.
- Logika reguły: [`src/lib/recurrence.ts`](src/lib/recurrence.ts) (wspólna dla serwera
  i formularzy), generator: [`taskSeries.ts`](src/server/services/taskSeries.ts).

### Import zadań i checklisty z CSV i Excela — poza specyfikacją v1.0 (grudzień 2026)
- **Gdzie:** Zadania → **Importuj** (projekt dla wierszy bez kodu wybiera się w oknie) i karta
  projektu → Zadania → **Importuj** (projekt jest stały). Importuje zadania, spotkania i calle
  projektowe oraz pozycje checklisty projektu; zadań sprzedażowych (CRM) import nie obsługuje.
- **Szablon XLSX** (`/api/tasks/import/template`) ma cztery arkusze: „Zadania” i „Checklista”
  z listami rozwijanymi (rodzaj, status, priorytet, projekt, etap, wykonawca, faza),
  „Instrukcja” z opisem kolumn i przykładami z prawdziwych danych oraz „Słowniki” z projektami,
  etapami i osobami, które import rozpozna. Słowniki biorą tylko projekty w zasięgu
  pobierającego. Szablony CSV to sam wiersz nagłówków (UTF-8 z BOM, średnik) — osobno zadania
  (`?format=csv`) i checklista (`?format=csv&arkusz=checklista`); jeden plik CSV to jedna część,
  rozpoznana po nagłówkach.
- **Kolumny:** Tytuł (wymagany), Projekt (kod albo nazwa), Etap (nazwa z harmonogramu projektu),
  Rodzaj, Status, Priorytet, Wykonawca i Współpracownicy (e-mail albo imię i nazwisko), Start,
  Termin, Godziny szacowane, Miejsce / link, Opis. Nagłówki i wartości rozpoznawane bez względu
  na wielkość liter i ogonki; nieznane kolumny są pomijane z ostrzeżeniem.
- **Dwa kroki:** podgląd waliduje każdy wiersz tymi samymi regułami co `POST /api/tasks`
  (zakres projektu, aktywni użytkownicy, spójny termin, ten sam schemat Zod) i pokazuje błędy
  z numerem wiersza z arkusza. Zapis idzie tylko przy pliku bez błędów — wszystkie wiersze
  w jednej transakcji albo żaden, żeby poprawiony plik dało się wczytać ponownie bez dubli.
  Ostrzeżenia (tytuł już jest w projekcie, termin poza ramami etapu) nie blokują zapisu.
- **Checklista** (arkusz „Checklista”): Pozycja (wymagana, 2–300 znaków), Projekt (kod albo
  nazwa; puste — projekt z okna importu), Faza (Explore / Engineer / Execute / Elevate albo opis
  fazy; puste — bieżąca faza projektu). Pozycje dodaje tylko opiekun projektu albo Administrator,
  jak na karcie projektu. Trafiają na koniec checklisty, w kolejności z pliku; pozycja, która już
  jest na checkliście albo powtarza się w pliku, dostaje ostrzeżenie. Zadania i checklista
  zapisują się w jednej transakcji — błąd w którejkolwiek części blokuje cały plik.
- **Daty:** komórki dat Excela, `RRRR-MM-DD` albo `DD.MM.RRRR`, z godziną lub bez (czas polski).
  Spotkanie z samym początkiem dostaje koniec jak w oknie dodawania (60 min, call 30 min).
- **Po zapisie:** jedno zbiorcze powiadomienie na osobę (przy jednym zadaniu — jak przy ręcznym
  przypisaniu), jeden wpis `IMPORT` w dzienniku audytu z kodami zadań, przeliczenie RAG,
  wysyłka spotkań i calli do Kalendarza Google.
- **Formaty bez zewnętrznej biblioteki:** XLSX czyta i zapisuje
  [`src/server/spreadsheet/`](src/server/spreadsheet/) (ZIP przez `node:zlib`), CSV rozpoznaje
  kodowanie (UTF-8, UTF-16, Windows-1250 ze starszego Excela) i separator (`;`, `,`, tabulator).
  Stary binarny format **.xls (Excel 97–2003) nie jest obsługiwany** — import prosi o zapisanie
  pliku jako XLSX albo CSV. Limity: 2 MB i 500 wierszy w każdej części (zadania, checklista).

### Zadania i checklista na karcie projektu — poza specyfikacją v1.0 (grudzień 2026)
- **Zadania:** sekcja „Zadania” ma **+ Nowe zadanie** (okno z projektem ustawionym na stałe
  i wyborem etapu z harmonogramu) i **Importuj**. Okno nowego zadania na stronie Zadania też
  pokazuje etapy wybranego projektu. API odrzuca etap z innego projektu (422) przy zakładaniu
  i przy zmianie zadania.
- **Checklista:** opiekun projektu i Administrator dodają pozycje (z wyborem fazy, domyślnie
  bieżąca faza projektu), zmieniają treść i fazę oraz usuwają pozycje (✎ / ×). Odhaczanie
  zostaje jak było: Administrator, Partner, opiekun i osoby z zadaniami w projekcie.
  `POST /api/checklist`, `PATCH`/`DELETE /api/checklist/[id]`; każda zmiana trafia do dziennika
  audytu z wartościami przed i po. Pozycje z szablonu typu usługi można edytować tak samo.

### Komentarze i notatki przy zadaniach i projektach — poza specyfikacją v1.0 (grudzień 2026)
- **Komentarze** to rozmowa z @wzmiankami. Do tej pory były tylko na stronie zadania, teraz
  także na karcie projektu (sekcja „Komentarze”, kotwica `#komentarze`). Lista „@ Wspomnij”
  pokazuje tylko osoby, które widzą zadanie albo projekt, a serwer pomija wzmianki o innych —
  powiadomienie nie niesie fragmentu rozmowy komuś spoza projektu. Komentarz usuwa autor albo
  Administrator.
- **Notatki** to ustalenia i kontekst, który ma zostać: opcjonalny tytuł, treść do 20 000 znaków
  z klikalnymi linkami, przypinanie na górze, długie notatki zwinięte. Dodaje je każdy, kto widzi
  zadanie albo projekt; zmienia, przypina i usuwa autor albo Administrator. Zmiana tytułu lub
  treści pokazuje „edytowano” z datą (i nazwiskiem, gdy edytował ktoś inny niż autor); samo
  przypięcie się nie liczy.
- **Dane:** tabela `notatki` (model `Note`) i kolumna `projectId` w `komentarze` (migracja 13).
  Wpis należy do zadania albo do projektu — pilnuje tego `CHECK` w bazie. Trasy: `GET/POST
  /api/comments` (`taskId` albo `projectId`), `POST /api/team-notes`, `PATCH`/`DELETE /api/team-notes/[id]`.
  Dziennik audytu zapisuje tytuł notatki i zmienione pola, bez treści.
- **RODO:** notatki autora są w eksporcie danych użytkownika, notatki przy zadaniach
  sprzedażowych — w eksporcie klienta; anonimizacja klienta czyści je jak komentarze.
  Kopie dzienne obejmują tabelę `notatki`.

### Wyszukiwarka, menu na telefonie, historia zadania — audyt z 23.12.2026
- **Wyszukiwarka globalna** — `Ctrl+K` / `⌘K` albo „Szukaj…” w menu. Projekty (kod, nazwa,
  klient), zadania (kod, tytuł), klienci (nazwa, NIP), osoby kontaktowe (nazwisko, e-mail),
  szanse i eksperci w jednym oknie; strzałki wybierają, Enter otwiera. Każdy rodzaj wyników
  przechodzi przez ten sam zakres co listy w module — konsultant nie znajdzie projektu ani
  klienta, którego nie widzi. Bez pól finansowych. Trasa `GET /api/search?q=` (min. 2 znaki),
  logika w [`search.ts`](src/server/services/search.ts).
- **Menu na telefonie.** Menu boczne jest ukryte poniżej 768 px i wcześniej nie miało zamiennika —
  na telefonie nie dało się przejść do innego modułu ani się wylogować. Teraz u góry jest pasek
  z wyszukiwarką, powiadomieniami i przyciskiem menu (wysuwany panel z tymi samymi pozycjami,
  przełącznikiem motywu i „Wyloguj”).
- **Historia zmian na karcie zadania** — zwinięta sekcja pod komentarzami: kto, kiedy i co
  zmienił („status → W toku, priorytet → Wysoki”, „dodano współpracownika: …”), z dziennika
  audytu, ostatnie 50 wpisów. Treści opisu nie pokazuje — tylko „zmieniono opis”.

### Weryfikacja dwuetapowa — audyt z 23.12.2026
Usprawnienia → **Weryfikacja dwuetapowa**: kod QR (albo klucz do wpisania ręcznie) dla
aplikacji uwierzytelniającej, potwierdzenie pierwszym kodem, 8 kodów zapasowych pokazanych raz
(do pobrania jako plik). Potem logowanie hasłem i linkiem z e-maila wymaga 6-cyfrowego kodu
albo kodu zapasowego. Wyłączenie i nowe kody zapasowe — tylko z aktualnym kodem. Zgubiony
telefon: Administracja → Konta i role → kolumna „Weryfikacja 2-etapowa” → Resetuj (wylogowuje
osobę). Logowanie przez Google nie pyta o kod. Dane: kolumny `totp*` w `uzytkownicy`
(migracja 14), sekret zaszyfrowany. Kod QR rysuje własny koder bez zależności
([`qr.ts`](src/lib/qr.ts)), sprawdzony dekoderem systemowym. Szczegóły zabezpieczeń:
[BEZPIECZENSTWO.md](BEZPIECZENSTWO.md), sekcja 2.

### Dashboard finansowy (spec 04) — Faza 3
[`src/server/services/finance.ts`](src/server/services/finance.ts):
- **Rentowność** per projekt i per klient: wartość umowy vs. koszt pracy (godziny × stawka
  zamrożona w `TimeLog.rateSnapshot`) plus wartości umów podwykonawców. Projekt bez wartości
  umowy ma marżę `null`, nie zero — nieznane to nie to samo co zerowe.
- **Obciążenie zespołu**: zdolność = FTE × 8 h × dni robocze w oknie 30 dni; wykorzystanie
  liczone z rzeczywistych wpisów czasu.
- **Terminowość** zadań i kamieni milowych, osobno pozycje po terminie.
- **Pipeline wartości** ważony prawdopodobieństwem — prognoza, nie lista życzeń.
- **Raport executive** na żądanie z żywego stanu danych, eksport CSV (średnik + BOM, żeby
  Excel w polskiej lokalizacji otworzył go poprawnie) i wydruk do PDF.

### Cele i KPI — poza specyfikacją v1.0 (listopad 2026)
Moduł `/kpi` dla Administratora i Partnera (te same role co Finanse — wskaźniki niosą kwoty).
Cztery zakładki: **Pulpit KPI**, **Cele OKR**, **Analiza sprzedaży**, **Ustawienia**.

- **Wskaźnik przechowuje konfigurację, nie wartość.** Wartość liczy się przy każdym wyświetleniu
  z żywych danych ([`src/server/services/kpi.ts`](src/server/services/kpi.ts)) — zapamiętana
  rozjechałaby się z CRM przy pierwszej edycji szansy. Katalog 25 wskaźników (sprzedaż, klienci,
  finanse, zespół) z opisem sposobu liczenia jest w [`src/lib/kpi.ts`](src/lib/kpi.ts); obok
  wskaźniki ręczne (NPS, koszt marketingu) zasilane wpisami z datą.
- **Tempo zamiast surowej wartości** dla wskaźników narastających w trwającym miesiącu/kwartale —
  w połowie miesiąca każdy cel sprzedażowy świeciłby inaczej na czerwono. Porównanie
  z poprzednim okresem „do tego samego dnia”, nie z pełnym poprzednim okresem.
- **Kanał i data pozyskania leada** na szansie (`source`, `leadDate`; bez daty liczy się
  `createdAt`). Edycja szansy w pipeline pozwala uzupełnić je na starych szansach — analiza
  kanałów ostrzega, ile leadów z okresu jest bez kanału.
- **OKR**: cel na okres, kluczowe rezultaty ręczne (check-in z oceną pewności) albo „z danych”
  (ten sam katalog, liczony w okresie celu). Postęp ważony, oceniany wobec upływu czasu.
  **Zamknięcie celu zamraża** wyniki „z danych” — zamknięty kwartał nie zmienia oceny, gdy
  przyjdą dane z datą wsteczną.
- Ustawienia: kolejność, widoczność, cele, progi ostrzeżeń, filtry (kanał, usługa, opiekun),
  zestaw startowy (bez celów — cel to decyzja zarządu) i sugerowane wskaźniki z uzasadnieniem.

Migracja `4_cele_kpi` tylko dokłada kolumny i tabele. Na świeżym wdrożeniu pulpit jest pusty —
przycisk „Dodaj zestaw startowy”.

### Motyw jasny i ciemny
Przełącznik Jasny / Ciemny / Auto w bocznym menu i w nagłówku Celów i KPI (na telefonie nie ma
bocznego menu). Wybór zapisuje się w preferencjach konta. `color-scheme` na `:root` przełącza też
natywne kontrolki (listy, kalendarz pola daty) — dlatego zniknął dawny `filter: invert(1)` ikony
kalendarza, który razem z `color-scheme: dark` odwracał ją na czarną.

### Identyfikacja wizualna AdviseYou
Wygląd idzie za materiałami marki: granat `#0E1F44`, niebieski `#4788F2`, ostre narożniki,
bez cieni. Wszystkie kolory są tokenami w [`src/app/globals.css`](src/app/globals.css), osobno dla
jasnego i ciemnego motywu. Komponenty nie mają wpisanych kolorów.
- **Matowy jasny motyw (grudzień 2026).** Zamiast czystej bieli chłodne szarości: tło strony
  `#E3E5E9`, karty `#EEEFF1`, nagłówki tabel i pola `#E6E8EB`, obramowania `#D0D4DA`. Ekran
  mniej razi przy całodziennej pracy. Kolory statusów (zielony, bursztynowy, czerwony) są o ton
  ciemniejsze niż na bieli, żeby drobny tekst miał co najmniej 4,5:1 na każdej powierzchni.
  Wydruk raportu executive zostaje na białym papierze.
- **Dwa niebieskie.** `text-accent` to granat pośredni `#1F4FA8`, bo jasny niebieski ma na jasnym
  tle za słaby kontrast dla drobnego tekstu. `bg-brand` to niebieski marki `#4788F2` na paski,
  wykresy i kropki.
- **Przyciski główne.** `bg-accent-deep text-on-accent` daje granat z białym napisem; w ciemnym
  motywie niebieski z granatowym.
- **Granatowe płaszczyzny.** Menu boczne i panel logowania mają klasę `navy-scope`, która
  przestawia tokeny na wartości „na granacie”. Komponenty w środku nie potrzebują osobnych wariantów.
- **Elementy z materiałów marki.** `section-label` to granatowa etykieta nad tytułem strony,
  `hl` to niebieskie wyróżnienie w tytule, `chevrons` to strzałki faz.
- **Fonty.** Space Grotesk na tytuły, etykiety i liczby, Outfit na tekst. Pliki woff2 z licencją
  OFL leżą w `src/assets/fonts`, a nie są pobierane z Google: `next/font/google` dostawał w buildzie
  adresy bez rozszerzenia i wywracał kompilację. `font-mono` w kodzie oznacza etykiety i liczby,
  więc jest zmapowany na Space Grotesk z cyframi tabelarycznymi.
- **Zaokrąglenia.** Wszystkie `rounded-*` mają promień 0 (nadpisane w `@theme`). `rounded-full`
  zostaje tylko na kropkach i kółkach.
- **Logo i favicon.** Logo w `src/assets/brand` (białe, na granatowe płaszczyzny) to oficjalny
  plik marki, bez zmian proporcji. Favicon `src/app/icon.svg` to sygnet na granacie.

### Biblioteka ekspertów (spec 03) — Faza 3
Kartoteka podwykonawców niezależna od projektów, z przypisaniami (zakres, wartość umowy, okres).
Koszt podwykonawcy wchodzi wprost do rentowności projektu. Ekspert z historią przypisań jest
dezaktywowany, nie usuwany — inaczej zamknięte projekty straciłyby składnik kosztu.

### Panel Usprawnień (spec 06) — Faza 4
Zgłaszanie pomysłów ze statusem rozpatrzenia (nowy / w analizie / wdrożony / odrzucony);
skrzynka wszystkich zgłoszeń widoczna dla Administratora, autor widzi swoje. Personalizacja:
motyw, widok startowy po zalogowaniu (wejście w `/` kieruje na wybrany widok) i próg dni,
po którym termin staje się pilny.

### Integracje rejestrowe (spec 09) — Faza 4
[`src/lib/registry.ts`](src/lib/registry.ts) — pobranie danych firmy po NIP z wykazu podatników
VAT Ministerstwa Finansów albo po numerze KRS. **Zapytanie idzie wprost z przeglądarki**, więc
NIP klienta nie przechodzi przez nasz backend; domeny są na białej liście CSP, każda inna jest
blokowana. Wynik wypełnia pola formularza, nie zapisuje się sam.

### Administracja (spec 06) — Faza 4
Konta i role, słowniki konfiguracyjne, dziennik audytu. **Ostatnie aktywne konto administracyjne
jest chronione** przed degradacją i dezaktywacją (`409`), także przed usunięciem samego siebie.
Konto z historią pracy jest dezaktywowane zamiast usuwane.

**Hasła użytkowników** (kolumna „Hasło” w Kontach i rolach). Hasła nie da się „przypomnieć” —
w bazie jest tylko jego skrót — więc administrator ma dwie drogi:
- **link do ustawienia hasła**, ważny 48 godzin i jednorazowy. Z działającą pocztą idzie mailem
  na adres konta i nie wraca do administratora. Bez poczty (albo gdy dostawca odrzuci wiadomość)
  administrator dostaje link do skopiowania i przekazuje go sam — to nie poszerza jego uprawnień,
  bo i tak może ustawić hasło ręcznie. Dotychczasowe hasło działa, dopóki osoba nie ustawi nowego.
- **ręczne ustawienie hasła**, z generatorem 16 znaków bez łatwych do pomylenia liter i cyfr.

Ustawienie nowego hasła (obiema drogami) unieważnia wcześniej wysłane linki i zdejmuje blokadę
po nieudanych próbach logowania. Wpisy w dzienniku audytu: `PASSWORD_LINK`, `PASSWORD_RESET`,
`UPDATE` z `passwordChanged`; samo hasło nigdy tam nie trafia.

### Logowanie linkiem z e-maila (magic link) — poza specyfikacją v1.0 (grudzień 2026)
Na ekranie logowania „Zaloguj linkiem z e-maila” — link ważny 15 minut, jednorazowy. Działa
**tylko z pocztą** (`RESEND_API_KEY` i `EMAIL_FROM`); bez niej przycisk się nie pokazuje.
- Własne tokeny zamiast providera e-mail z Auth.js — ten wymaga adaptera z własnym schematem
  użytkowników, który kłóci się z naszym. Token: 32 losowe bajty, w bazie (`tokeny_logowania`,
  migracja `7_linki_logowania`) tylko skrót SHA-256. Wspólna tabela dla linków logowania i do hasła.
- **Samo otwarcie linku nie loguje.** Strona `/login/link` pokazuje przycisk, a token zużywa
  dopiero kliknięcie (POST do NextAuth, provider `magic-link`). Skanery poczty — np. ochrona
  linków w Outlooku — otwierają linki przed człowiekiem i zużyłyby jednorazowy token.
- Zużycie jest warunkowe (`usedAt IS NULL`), więc dwa równoległe kliknięcia nie dadzą dwóch sesji.
  Nowy link unieważnia poprzedni; link nie działa dla konta nieaktywnego ani zanonimizowanego.
- Odpowiedź na prośbę o link jest zawsze ta sama — formularz nie zdradza, czy konto istnieje.
  Limit: 3 linki na konto w ciągu 15 minut, żeby nie dało się zasypać czyjejś skrzynki.
- Powrót po zalogowaniu (`next`) przyjmuje wyłącznie ścieżki względne — link nie może
  przekierować poza aplikację.
- Strony `/login/*` działają bez sesji (wyjątek w middleware); trasy API leżą pod `/api/auth/*`,
  które middleware i tak pomija.

### Powiadomienia, notatki i komentarze (spec 03/05) — Faza 5
[`src/server/services/notifications.ts`](src/server/services/notifications.ts) — dwa źródła
powiadomień:
- **zdarzeniowe** — wzmianka w komentarzu, przypisanie zadania; tworzone przy zapisie,
- **proaktywne** — `scanForNotifications()` wykrywa zbliżające się terminy, opóźnienia,
  kamienie milowe i klientów bez kontaktu. Próg „zbliżającego się terminu" jest **indywidualny**:
  każdy użytkownik ma własne `urgentDays` z Panelu Usprawnień.

Każde powiadomienie ma klucz naturalny (rodzaj + link + odbiorca), więc ponowny skan nie zasypuje
skrzynki duplikatami — zweryfikowane: drugi skan pod rząd tworzy zero nowych wpisów.
Skan uruchamia Administrator z ekranu powiadomień; docelowo powinien wisieć na harmonogramie.

**Komentarze z @wzmiankami** pod zadaniem ([`TaskComments.tsx`](src/components/tasks/TaskComments.tsx)).
Wzmianka zapisuje się jako **id użytkownika, nie tekst** — zmiana nazwiska nie zrywa powiązania.
Usunięcie „@Imię Nazwisko" z treści przed wysłaniem cofa powiadomienie.

**Notatki ze spotkań** z konwersją punktu na zadanie jednym kliknięciem, bez opuszczania widoku
notatki. Punkt dłuższy niż 120 znaków trafia skrócony do tytułu, a w całości do opisu — nic
z ustalenia nie ginie. Notatka ze spotkania z klientem **przesuwa datę ostatniego kontaktu**,
inaczej przypomnienie o ciszy odpalałoby mimo odbytej rozmowy.

**Raporty statusowe** — historia RAG w czasie z paskiem, na którym widać, czy projekt się
poprawia, czy osuwa. RAG jest proponowany z wyliczenia, ale autor może go nadpisać: czasem
opiekun wie o czymś, czego terminy jeszcze nie pokazują. **Rozjazd między oceną a wyliczeniem
trafia do dziennika audytu** — sprawdzone: raport AMBER na projekcie wyliczonym jako RED
odnotował `override: true`.

**Karta zadania** ([`/tasks/[id]`](src/app/(dashboard)/tasks/[id]/page.tsx)) — opis, komentarze,
rejestracja czasu i historia wpisów w jednym miejscu.

### Kopie zapasowe (spec 10)
[`src/server/services/backup.ts`](src/server/services/backup.ts) — zrzut logiczny wszystkich
tabel w JSON (format `elevate-os-backup-v1`), robiony przez Prismę.

- **Dzienna, automatyczna** — raz dziennie, trzymana **w bazie** (tabela `kopie_dzienne`,
  gzip, ~8× mniej niż JSON) przez **14 dni**; starsze kasujemy przy kolejnej. Plan free
  Rendera nie ma crona ani trwałego dysku, więc kopię wyzwala **pierwszy ruch dnia**:
  wejście w aplikację (po wysłaniu strony, przez `after`), odświeżenie feedu kalendarza
  (Google/Outlook odpytują go same co kilka godzin), skan powiadomień i `npm run backup`.
  Dzień bez żadnego ruchu to dzień bez zmian w danych, więc nic nie ginie. Sprawdzenie
  najwyżej raz na 10 minut na proces; unikalny dzień w bazie pilnuje, żeby dwie instancje
  nie zrobiły dwóch kopii. Kopie pobiera Administrator z zakładki „Platforma” — każde
  pobranie trafia do dziennika (`BACKUP_DOWNLOAD`).
- **Ręczna na żądanie** — „Pobierz kopię teraz” w tej samej zakładce, od razu na dysk
  Administratora.
- Z ustawionym `BACKUP_DIR` (trwały wolumen) obie trafiają też na dysk serwera — trzymamy
  dziesięć ostatnich plików.

W kopii nie ma połączeń z Google (tokeny działają tylko z tym samym `AUTH_SECRET` — po
odtworzeniu konto łączy się ponownie), jednorazowych linków logowania ani prób logowania.

**Czego kopia dzienna nie załatwia:** leży w tej samej bazie, więc chroni przed pomyłką
w danych (usunięcie, zła migracja), nie przed utratą całej bazy. Na to: płatny plan bazy
z kopiami Rendera albo regularnie pobierana kopia.

**RODO:** dane osoby zanonimizowanej zostają w kopiach dziennych najdłużej 14 dni. Po
odtworzeniu bazy z kopii trzeba ponowić anonimizacje z rejestru żądań (`zadania_rodo`).

Zweryfikowane: kopia powstaje raz dziennie z każdego z czterech wyzwalaczy, druga tego
samego dnia się nie robi (także przy trzech procesach naraz), retencja zostawia 14 najnowszych,
pobrana kopia ma komplet tabel, a konsultant nie pobierze ani nie zobaczy listy.

### Kalendarz — dwie ścieżki (spec 09)

**1. Integracja z Google Calendar** ([`googleCalendar.ts`](src/server/services/googleCalendar.ts)) —
ELEVATE OS zakłada w koncie użytkownika **osobny kalendarz „ELEVATE OS”** i wypycha do niego
kamienie milowe, spotkania i terminy projektów. Nie mieszamy terminów projektowych z kalendarzem
prywatnym, a odłączenie sprowadza się do usunięcia jednego kalendarza po stronie Google.

- Zakres `calendar.app.created` — zakładanie własnych kalendarzy i wydarzenia **tylko w nich**;
  aplikacja nie widzi reszty kalendarzy użytkownika. (Pierwotny `calendar.events` nie pozwalał
  założyć kalendarza — Google odpowiadał 403 „insufficient authentication scopes”. Połączenie
  sprzed zmiany trzeba rozłączyć i połączyć ponownie; panel mówi to wprost.)
- Zgoda na kalendarz jest **osobna od logowania**. Logowanie prosi tylko o e-mail i imię; dostęp
  do kalendarza użytkownik nadaje świadomie i może go cofnąć bez tracenia możliwości logowania.
- Identyfikatory wydarzeń są **deterministyczne** (`sha1` z rodzaju i id encji, przemapowany
  na dozwolony przez Google alfabet base32hex) — ponowna synchronizacja aktualizuje wpisy
  zamiast je duplikować. Zweryfikowane: id są powtarzalne, rozdzielne między rodzajami
  i zgodne z regułami Google.
- Przepływ chroni **podpisany parametr `state`** (HMAC z `AUTH_SECRET`, ważność 10 minut) —
  bez niego ktoś mógłby podstawić własny kod autoryzacyjny i podpiąć swój kalendarz pod cudze
  konto. Zweryfikowane: state zmanipulowany, podrobiony i przeterminowany są odrzucane.
- Tokeny **nigdy nie wychodzą na klienta** — trasa statusu nie selektuje pól `accessToken`
  ani `refreshToken`. Rozłączenie cofa zgodę po stronie Google, zanim skasuje tokeny u nas.
- Synchronizacja jest jednokierunkowa: zmiany zrobione w Google zostaną nadpisane.
- **Zmiany spotkań i calli idą od razu**: zapis, przesunięcie, zmiana uczestników, usunięcie
  i nowe wystąpienia serii są wypychane po odpowiedzi (Next `after`) do kalendarzy osób,
  których dotyczą — także osoby odpiętej albo wykonawcy usuniętego zadania (jej wydarzenie
  znika). Dotyczy kont, które choć raz zsynchronizowały kalendarz.
- **Pełna synchronizacja sprząta**: wydarzenia ELEVATE są oznaczone
  (`extendedProperties.private.elevateOs`), więc po wypchnięciu wszystkiego usuwane są nasze
  wydarzenia, których w ELEVATE już nie ma (z ostatnich 90 dni i przyszłości). Wydarzeń
  dodanych w tym kalendarzu ręcznie sprzątanie nie dotyka.
- Scheduler synchronizuje kalendarze wszystkich połączonych kont — awaria u jednego użytkownika
  nie blokuje reszty.
- Przetestowane na podstawionym API Google (insert/409→PUT, DELETE, lista z filtrem znacznika):
  wystąpienia serii trafiają z właściwą godziną, usunięte i zamienione w zwykłe zadanie znikają,
  ponowne wypchnięcie nie dubluje, cudze wydarzenia zostają.

Panel połączenia jest w **Panelu Usprawnień**, bo to ustawienie osobiste, nie systemowe.

**2. Feed iCal** ([`calendar.ts`](src/server/services/calendar.ts)) — dla osób, które nie chcą
łączyć konta Google. Feed RFC 5545 z osobistym tokenem w adresie (aplikacja kalendarza nie ma
ciasteczka sesji). Token jest odwoływalny: nowy natychmiast psuje poprzednią subskrypcję
(sprawdzone: stary adres → `401`, nowy → `200`). Adres w zakładce „Platforma".

Obie ścieżki zawężają wydarzenia do widoczności roli.

### Poczta transakcyjna (spec 09)
[`src/server/services/email.ts`](src/server/services/email.ts) — dostawca jest **opcjonalny**:
bez `RESEND_API_KEY` wysyłka jest pomijana z wpisem w logu, a aplikacja działa normalnie.
Wdrożenie nie blokuje się na koncie u dostawcy poczty. Mail niesie powód i link, nigdy pól
finansowych ani danych klientów — poczta wychodzi poza kontrolowany kanał.

### Harmonogram skanu powiadomień (spec 11)
`POST /api/cron/scan` chroniony sekretem `CRON_SECRET` w nagłówku, **nie sesją** — scheduler nie
ma ciasteczka. Bez ustawionego sekretu trasa odmawia zawsze (`503`), żeby nie stała się publicznym
przyciskiem do generowania powiadomień. Wysyła jedno zbiorcze podsumowanie na osobę, nie mail
na każde powiadomienie.

Skan najpierw dogenerowuje kolejne wystąpienia zadań cyklicznych (bez dławienia), żeby
powiadomienia i kalendarze już je widziały.

Podpięcie pod cron:

```
0 7 * * *  curl -X POST https://elevate.adviseyou.pl/api/cron/scan \
             -H "Authorization: Bearer $CRON_SECRET"
```

### Logowanie przez konto Google (spec 09)
Provider wchodzi do konfiguracji **tylko gdy są klucze** — bez nich przycisk nie pojawia się na
ekranie logowania, zamiast wywalać się przy próbie użycia.

- Na **istniejące** konto wpuszcza tylko, gdy jest aktywne i Google zweryfikował adres.
- **Nowe konto** (rola Konsultant) zakłada wyłącznie dla konta Google Workspace firmy:
  claim `hd` musi być równy `GOOGLE_WORKSPACE_DOMAIN`. Bez tej zmiennej nie zakłada kont
  wcale. Samo dopasowanie końcówki adresu nie wystarcza: prywatne konto Google założone
  na służbowy adres też ma zweryfikowany e-mail.
- Google zwraca własne `sub`, które podmieniamy na id z naszej bazy — reszta aplikacji dostaje
  jeden spójny identyfikator niezależnie od sposobu logowania.
- Reszta profilu Google jest odrzucana (spec 09): bierzemy e-mail i imię.

**Stan: kod gotowy, integracja wyłączona.** Bez `AUTH_GOOGLE_ID` i `AUTH_GOOGLE_SECRET`
przycisk logowania się nie pokazuje, a panel Kalendarza mówi wprost, że wdrożenie nie ma
kluczy — nic się nie psuje. Włączenie to klient OAuth w Google Cloud Console (bezpłatny)
i dwie zmienne środowiskowe na Renderze, bez zmian w kodzie:

1. Google Cloud Console → nowy projekt → włączyć **Google Calendar API**.
2. Ekran zgody OAuth: przy kontach firmowych w Google Workspace — typ **Internal** (bez
   weryfikacji przez Google). Typ **External** w trybie testowym działa dla dopisanych
   użytkowników testowych, ale Google unieważnia wtedy zgodę na kalendarz po 7 dniach;
   na stałe wymaga publikacji i weryfikacji aplikacji (zakres kalendarza jest „wrażliwy”).
   W polu polityki prywatności podaj `<AUTH_URL>/polityka-prywatnosci`.
3. Dane logowania → identyfikator klienta OAuth → aplikacja internetowa, dwa adresy powrotu:
   `<AUTH_URL>/api/auth/callback/google` (logowanie) i
   `<AUTH_URL>/api/google/calendar/callback` (kalendarz).
4. Na Renderze: `AUTH_GOOGLE_ID` i `AUTH_GOOGLE_SECRET` (wdrożenie zrobi się samo).

**Kalendarz działa bez Google.** Feed iCal (Administracja → Platforma) subskrybujesz
w Kalendarzu Google, Outlooku albo Apple Calendar — za darmo, także na koncie prywatnym.
Różnica wobec integracji przez API: feed jest tylko do odczytu i odświeża się co kilkanaście
minut, zamiast wypychać wydarzenia natychmiast do osobnego kalendarza.

Pełna instrukcja konfiguracji, gdyby kiedyś była potrzebna, jest w [`.env.example`](.env.example).

### Bezpieczeństwo i RODO (spec 10)

Pełny opis: **[BEZPIECZENSTWO.md](BEZPIECZENSTWO.md)** — kontrola dostępu, szyfrowanie,
sesje, nagłówki, ślad audytowy, kategorie danych osobowych, prawa podmiotów, retencja
i lista tego, czego brakuje. Dokumentacja organizacyjna (rejestr czynności, podmioty
przetwarzające, procedury żądań i naruszeń): **[RODO.md](RODO.md)**. Ustalenia audytu
z 07.12.2026 i ich status: **[AUDYT-BEZPIECZENSTWA.md](AUDYT-BEZPIECZENSTWA.md)**.

W skrócie:
- **Trzy warstwy kontroli dostępu**: `rbac.ts` (rola → moduł), `access.ts` (użytkownik →
  rekord), `redact.ts` (rola → pola). Uprawnienia czytane świeżo z bazy przy każdym żądaniu.
- **Tokeny OAuth Google szyfrowane w spoczynku** (AES-256-GCM, klucz z HKDF z `AUTH_SECRET`) —
  wyciek kopii bazy nie oddaje dostępu do kalendarzy.
- **Blokada logowania** na dwóch poziomach: para (IP, e-mail) oraz sam e-mail — bo
  `X-Forwarded-For` pochodzi od klienta i można go zmyślić.
- **Weryfikacja dwuetapowa (TOTP)** do włączenia przez każdego użytkownika, zasady haseł
  (lista najczęstszych, hasła demonstracyjne zablokowane na produkcji), równy czas odpowiedzi
  logowania i powrót po zalogowaniu tylko w obrębie aplikacji.
- **Sesje odwoływalne**: zmiana hasła, dezaktywacja i „wyloguj na wszystkich urządzeniach”
  unieważniają wydane sesje od razu (`sessionsValidAfter`, migracja `10_sesje_rodo`).
- **CSP z zamkniętą listą domen**, HSTS, `X-Frame-Options: DENY`, COOP i CORP; middleware
  odrzuca żądania zapisu do API wysłane z obcej witryny (`Sec-Fetch-Site`).
- **Ślad audytowy** każdej operacji zapisu; hasła i tokeny nigdy do niego nie trafiają.
- **RODO**: publiczna polityka prywatności (`/polityka-prywatnosci`, dane Administratora
  w [`legal.ts`](src/lib/legal.ts)); eksport danych (każdy własne bez pytania
  Administratora — Usprawnienia → Twoje dane i prywatność); anonimizacja konta, klienta,
  pojedynczej osoby kontaktowej albo eksperta zamiast usunięcia, z wyczyszczeniem dziennika
  zmian; rejestr żądań. Sprzątanie retencyjne uruchamia się samo raz dziennie, a okresy są
  w jednym miejscu: [`retention.ts`](src/lib/retention.ts). Panel administracyjny → zakładka RODO.

## Czego jeszcze nie ma

Zakres specyfikacji jest domknięty. Stan po audycie z 23.12.2026 — pełna lista z uzasadnieniem
w [AUDYT-2026-12.md](AUDYT-2026-12.md):

| Zakres | Stan |
|---|---|
| Wysyłka poczty w produkcji | kod gotowy; na produkcji brak `RESEND_API_KEY` i `EMAIL_FROM` — nie ma logowania linkiem, powiadomienia zostają w aplikacji, link do hasła Administrator przekazuje sam |
| Kopie poza serwerem i odtworzenie przez interfejs | kopie dzienne powstają same i da się je pobrać, ale leżą w tej samej bazie (plan free bez kopii dostawcy); przywracanie robi się ręcznie |
| Podzadania i zależności między zadaniami | brak w modelu danych |
| Załączniki do zadań i projektów | brak; wymaga decyzji o miejscu na pliki (dysk Rendera jest ulotny) |
| Etykiety zadań, zapisane filtry | brak; filtry są w adresie strony |
| Zmiana reguły istniejącej serii | regułę ustala się przy zakładaniu; zmiana częstotliwości = „Zakończ powtarzanie” i nowa seria (dane i godzinę zmienia „to i kolejne”) |

### Znane ostrzeżenie buildu
`jose` wewnątrz `@auth/core` używa `CompressionStream`, którego Edge Runtime nie wspiera. To
ostrzeżenie upstreamu NextAuth v5, nie naszego kodu — dotyczy skompresowanych JWE, których nie
tworzymy. Build przechodzi.

### Świadome odstępstwa od specyfikacji

1. **`zespol` i `uzytkownicy` scalone w jeden model `User`.** Specyfikacja wymienia je osobno,
   ale profil zespołowy (FTE, stawka godzinowa, stanowisko) nie ma sensu bez konta, a rozdział
   dokładałby złączenie do każdego zapytania o obciążenie. Pola zespołowe siedzą na `User`.
2. **Ekspert zewnętrzny nie jest czwartą rolą.** Sekcja 06 definiuje trzy role i tak jest
   zaimplementowane. `ExternalExpert` to kartoteka z opcjonalnym powiązaniem `userId` — ekspert
   z kontem loguje się jako `CONSULTANT` i widzi wyłącznie swoje zadania dzięki
   `projectScopeWhere`.
3. **`TimeLog` jako osobna encja.** Nie ma jej na liście w sekcji 08, ale rentowność
   „per konsultant" ze spec 04 jest bez niej niepoliczalna. `Task.actualHours` pozostaje sumą
   utrzymywaną przy zapisie wpisu.
4. **Ocena RAG w raporcie statusowym może nadpisać wyliczenie.** Specyfikacja mówi, że RAG jest
   liczony automatycznie — i tak działa na karcie projektu. Raport statusowy to jednak ocena
   człowieka w danym momencie; blokowanie rozjazdu zmusiłoby opiekuna do pisania nieprawdy albo
   do omijania narzędzia. Zamiast blokady: rozjazd jest odnotowany w dzienniku audytu.
5. **Wzmianki bez parsowania tekstu.** `@Imię Nazwisko` w treści to tylko wyświetlanie; wiążąca
   jest lista id wysłana osobnym polem. Parsowanie nazwisk z tekstu łamałoby się przy zbieżnych
   nazwiskach i przy każdej zmianie nazwiska w systemie.
