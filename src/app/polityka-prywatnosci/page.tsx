import type { ReactNode } from "react";
import Link from "next/link";
import { LEGAL } from "@/lib/legal";
import {
  CLIENT_RETENTION_YEARS,
  DAILY_BACKUP_KEEP as DAILY_KEEP,
  PROSPECT_REVIEW_YEARS,
  RETENTION_DAYS,
} from "@/lib/retention";

export const metadata = { title: "Polityka prywatności — ELEVATE OS" };

/**
 * Polityka prywatnosci platformy ELEVATE OS (art. 13 i 14 RODO) — strona publiczna,
 * dostepna bez logowania: czytaja ja takze osoby kontaktowe klientow i eksperci,
 * ktorzy nie maja konta, a Google wymaga jej adresu na ekranie zgody OAuth.
 *
 * Okresy przechowywania pochodza z tych samych stalych, ktorych uzywa sprzatanie
 * retencyjne — tekst nie rozjedzie sie z tym, co system robi.
 */

function Section({ n, title, children }: { n: number; title: string; children: ReactNode }) {
  return (
    <section className="mt-10">
      <h2 className="font-display text-[20px] font-bold tracking-tight text-ink">
        <span className="mr-2 font-mono text-[14px] text-accent">{String(n).padStart(2, "0")}</span>
        {title}
      </h2>
      <div className="mt-3 space-y-3 text-[14.5px] leading-relaxed text-ink-soft">{children}</div>
    </section>
  );
}

function Table({ head, rows }: { head: string[]; rows: ReactNode[][] }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[560px] border border-border text-left text-[13.5px]">
        <thead>
          <tr className="bg-surface-2">
            {head.map((h) => (
              <th key={h} className="border-b border-border px-3 py-2 font-semibold text-ink">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, i) => (
            <tr key={i} className="border-b border-border align-top last:border-0">
              {row.map((cell, j) => (
                <td key={j} className="px-3 py-2">
                  {cell}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export default function PrivacyPolicyPage() {
  const mail = (
    <a href={`mailto:${LEGAL.privacyEmail}`} className="text-accent hover:underline">
      {LEGAL.privacyEmail}
    </a>
  );

  return (
    <main className="min-h-screen bg-bg">
      <header className="navy-scope px-6 py-5 md:px-14">
        <div className="mx-auto flex max-w-[820px] items-center justify-between gap-4">
          <span className="font-display text-[17px] font-bold text-ink">
            ELEVATE <span className="hl">OS</span>
          </span>
          <Link href="/login" className="text-[13px] font-semibold text-accent hover:underline">
            Przejdź do platformy →
          </Link>
        </div>
      </header>

      <article className="mx-auto max-w-[820px] px-6 pb-20 pt-10 md:px-0">
        <span className="section-label">RODO</span>
        <h1 className="mt-3 font-display text-[34px] font-bold leading-tight tracking-tight text-ink">
          Polityka prywatności platformy ELEVATE OS
        </h1>
        <p className="mt-2 font-mono text-[12px] text-muted">
          Wersja {LEGAL.policyVersion} · obowiązuje od {LEGAL.policyDate}
        </p>
        <p className="mt-5 text-[15px] leading-relaxed text-ink-soft">
          ELEVATE OS to wewnętrzna platforma, w której zespół {LEGAL.controllerName} prowadzi
          projekty doradcze, sprzedaż i rozliczenia. Ten dokument wyjaśnia, czyje dane w niej
          przetwarzamy, po co, jak długo i jakie prawa przysługują osobom, których dotyczą
          (art. 13 i 14 RODO).
        </p>

        <Section n={1} title="Administrator danych">
          <p>
            Administratorem danych osobowych jest <strong>{LEGAL.controllerFullName}</strong>{" "}
            z siedzibą {LEGAL.controllerSeat}, {LEGAL.controllerAddress}, wpisana do rejestru
            przedsiębiorców Krajowego Rejestru Sądowego prowadzonego przez {LEGAL.registryCourt}{" "}
            pod numerem KRS {LEGAL.krs}, NIP {LEGAL.nip}, REGON {LEGAL.regon}, kapitał zakładowy{" "}
            {LEGAL.shareCapital}. W sprawach danych osobowych napisz na {mail}.
          </p>
          <p>
            {LEGAL.dpoEmail ? (
              <>
                Inspektor ochrony danych:{" "}
                <a href={`mailto:${LEGAL.dpoEmail}`} className="text-accent hover:underline">
                  {LEGAL.dpoEmail}
                </a>
                .
              </>
            ) : (
              "Administrator nie wyznaczył inspektora ochrony danych — nie ma takiego obowiązku (art. 37 RODO). Wszystkie sprawy obsługujemy pod adresem podanym wyżej."
            )}
          </p>
        </Section>

        <Section n={2} title="Czyje dane przetwarzamy">
          <ul className="list-disc space-y-1.5 pl-5">
            <li>
              <strong>Użytkownicy platformy</strong> — pracownicy i współpracownicy AdviseYou, którym
              założono konto.
            </li>
            <li>
              <strong>Osoby kontaktowe klientów i potencjalnych klientów</strong> — osoby, z którymi
              rozmawiamy o współpracy albo realizujemy projekt.
            </li>
            <li>
              <strong>Eksperci zewnętrzni</strong> — specjaliści, z którymi współpracujemy przy
              projektach.
            </li>
            <li>
              <strong>Klienci prowadzący jednoosobową działalność</strong> — ich dane firmowe są
              jednocześnie danymi osobowymi.
            </li>
          </ul>
        </Section>

        <Section n={3} title="Cele i podstawy prawne">
          <Table
            head={["Cel", "Dane", "Podstawa prawna"]}
            rows={[
              [
                "Konto i dostęp do platformy, organizacja pracy zespołu",
                "imię i nazwisko, e-mail, stanowisko, wymiar pracy, stawka, ustawienia",
                "art. 6 ust. 1 lit. b RODO (umowa) i lit. f (organizacja pracy)",
              ],
              [
                "Bezpieczeństwo platformy: logowanie, blokada nadużyć, dziennik zmian",
                "e-mail, adres IP, czas i wynik logowania, historia operacji",
                "art. 6 ust. 1 lit. f — prawnie uzasadniony interes: ochrona systemu i danych",
              ],
              [
                "Pozyskanie klienta, oferta, realizacja i rozliczenie projektu",
                "dane kontaktowe i stanowisko osoby kontaktowej, notatki ze spotkań, zadania i terminy",
                "art. 6 ust. 1 lit. f — prawnie uzasadniony interes: prowadzenie relacji biznesowej; lit. b, gdy osoba sama jest stroną umowy",
              ],
              [
                "Współpraca z ekspertami zewnętrznymi",
                "imię i nazwisko, specjalizacja, firma, dane kontaktowe, stawka, dostępność",
                "art. 6 ust. 1 lit. b (umowa) i lit. f",
              ],
              [
                "Rozliczenia i obowiązki podatkowe",
                "dane firmowe klienta, ewidencja czasu pracy, wartości umów",
                "art. 6 ust. 1 lit. c — obowiązki z przepisów o rachunkowości i podatkach",
              ],
              [
                "Ustalenie, dochodzenie i obrona roszczeń",
                "dane potrzebne do wykazania przebiegu współpracy",
                "art. 6 ust. 1 lit. f",
              ],
            ]}
          />
          <p>
            Nie podejmujemy wobec nikogo decyzji opartych wyłącznie na zautomatyzowanym
            przetwarzaniu i nie profilujemy osób w rozumieniu art. 22 RODO.
          </p>
        </Section>

        <Section n={4} title="Skąd mamy dane">
          <p>
            Dane użytkowników pochodzą od nich samych albo od AdviseYou jako pracodawcy lub
            zleceniodawcy. Dane osób kontaktowych i ekspertów mamy od tych osób, od firmy, w której
            pracują (naszego klienta lub partnera), albo z publicznych rejestrów: KRS, CEIDG i wykazu
            podatników VAT (art. 14 RODO). Zakres to dane służbowe: imię i nazwisko, stanowisko,
            służbowy e-mail i telefon oraz przebieg kontaktów.
          </p>
        </Section>

        <Section n={5} title="Komu przekazujemy dane">
          <p>
            Dane nie są sprzedawane ani udostępniane w celach marketingowych. Dostęp mają osoby
            z zespołu AdviseYou w zakresie wynikającym z ich roli oraz dostawcy, którzy przetwarzają
            dane w naszym imieniu na podstawie umów powierzenia:
          </p>
          <Table
            head={["Dostawca", "Rola", "Miejsce przetwarzania"]}
            rows={[
              [
                "Render Services, Inc.",
                "hosting aplikacji i bazy danych",
                "Unia Europejska (Frankfurt); dostawca z USA",
              ],
              [
                "Resend, Inc.",
                "wysyłka powiadomień i linków logowania e-mailem",
                "USA",
              ],
              [
                "Google Ireland Ltd / Google LLC",
                "logowanie kontem Google i synchronizacja z Kalendarzem Google — tylko u osób, które je włączyły",
                "UE i USA",
              ],
            ]}
          />
          <p>
            Przy przekazaniu danych poza Europejski Obszar Gospodarczy stosujemy zabezpieczenia
            z rozdziału V RODO: decyzję Komisji Europejskiej o odpowiednim stopniu ochrony
            (EU–US Data Privacy Framework) albo standardowe klauzule umowne zatwierdzone przez
            Komisję. Kopię tych zabezpieczeń udostępnimy na prośbę wysłaną na {mail}.
          </p>
          <p>
            Przy wpisywaniu NIP przeglądarka pobiera dane firmy z publicznych rejestrów
            (Ministerstwo Finansów, Ministerstwo Sprawiedliwości, CEIDG). Danych mogą żądać
            uprawnione organy publiczne na podstawie przepisów prawa.
          </p>
        </Section>

        <Section n={6} title="Jak długo przechowujemy dane">
          <Table
            head={["Dane", "Okres"]}
            rows={[
              ["Konto użytkownika", "przez czas współpracy; potem konto jest wyłączane, a na żądanie anonimizowane"],
              [
                "Dane klienta i osób kontaktowych",
                `do ${CLIENT_RETENTION_YEARS} lat od zakończenia ostatniego projektu (terminy z przepisów podatkowych i rachunkowych), potem przegląd i anonimizacja`,
              ],
              [
                "Potencjalni klienci, z którymi nie podjęliśmy współpracy",
                `do ${PROSPECT_REVIEW_YEARS} lat od ostatniego kontaktu, potem przegląd i anonimizacja; wcześniej — na Twój sprzeciw`,
              ],
              ["Próby logowania (e-mail, adres IP)", `${RETENTION_DAYS.loginAttempts} dni`],
              ["Jednorazowe linki logowania i zmiany hasła", `${RETENTION_DAYS.authTokens} dni od wygaśnięcia`],
              ["Przeczytane powiadomienia", `${RETENTION_DAYS.readNotifications} dni`],
              ["Dziennik zmian (kto, co i kiedy zmienił)", `${Math.round(RETENTION_DAYS.auditLog / 365)} lata`],
              ["Automatyczne kopie zapasowe", `${DAILY_KEEP} dni`],
            ]}
          />
          <p>
            Anonimizacja zastępuje dane osobowe znacznikami. Rekordy finansowe zostają, ale nie da
            się ich już powiązać z osobą. Dane osoby zanonimizowanej znikają z kopii zapasowych
            najpóźniej po {DAILY_KEEP} dniach.
          </p>
        </Section>

        <Section n={7} title="Twoje prawa">
          <p>Masz prawo do:</p>
          <ul className="list-disc space-y-1.5 pl-5">
            <li>dostępu do swoich danych i otrzymania ich kopii (art. 15),</li>
            <li>sprostowania danych (art. 16),</li>
            <li>usunięcia danych (art. 17), jeśli nie musimy ich dalej przechowywać na mocy przepisów,</li>
            <li>ograniczenia przetwarzania (art. 18),</li>
            <li>przeniesienia danych, które od Ciebie otrzymaliśmy, w formacie do odczytu maszynowego (art. 20),</li>
            <li>
              <strong>sprzeciwu</strong> wobec przetwarzania opartego na prawnie uzasadnionym
              interesie (art. 21) — wtedy przestajemy przetwarzać dane, chyba że wykażemy ważne,
              prawnie uzasadnione podstawy albo potrzebę obrony roszczeń,
            </li>
            <li>
              wniesienia skargi do Prezesa Urzędu Ochrony Danych Osobowych (ul. Stawki 2,
              00-193 Warszawa, uodo.gov.pl), jeśli uważasz, że przetwarzamy dane niezgodnie z prawem.
            </li>
          </ul>
          <p>
            Żądanie wyślij na {mail}. Odpowiadamy w ciągu miesiąca (art. 12 ust. 3 RODO), a każde
            żądanie odnotowujemy w rejestrze. Użytkownicy platformy mogą sami pobrać kopię swoich
            danych i wylogować wszystkie sesje w zakładce <em>Panel Usprawnień</em>.
          </p>
          <p>
            Podanie danych przez użytkownika jest warunkiem założenia konta. Osoby kontaktowe
            i eksperci nie mają obowiązku podawania danych, ale bez nich nie możemy prowadzić
            współpracy.
          </p>
        </Section>

        <Section n={8} title="Pliki cookie">
          <p>
            Platforma używa wyłącznie niezbędnych plików cookie: ciasteczka sesji (utrzymuje
            zalogowanie, wygasa po 12 godzinach), tokenu chroniącego formularz logowania oraz
            ciasteczek technicznych przy logowaniu kontem Google. Nie używamy cookie analitycznych,
            reklamowych ani narzędzi śledzących i nie ładujemy skryptów zewnętrznych firm. Na
            niezbędne cookie zgoda nie jest wymagana. Możesz je usunąć w przeglądarce, ale wtedy
            zalogowanie nie będzie możliwe.
          </p>
        </Section>

        <Section n={9} title="Jak chronimy dane">
          <p>
            Połączenie z platformą jest szyfrowane (HTTPS z HSTS), a dane leżą w centrum danych
            w Unii Europejskiej. Hasła przechowujemy wyłącznie jako skróty bcrypt, a tokeny dostępu
            do kalendarzy szyfrujemy (AES-256-GCM). Dostęp do danych zależy od roli i przypisania do
            projektu, a dane finansowe są ukryte przed osobami, które ich nie potrzebują. Każda
            zmiana trafia do dziennika. Logowanie blokuje się po serii nieudanych prób, a zmiana
            hasła wylogowuje wszystkie urządzenia. Jeśli dojdzie do naruszenia ochrony danych,
            zgłosimy je Prezesowi UODO w ciągu 72 godzin i powiadomimy osoby, których dotyczy, gdy
            wymaga tego art. 34 RODO.
          </p>
        </Section>

        <Section n={10} title="Zmiany polityki">
          <p>
            Politykę aktualizujemy, gdy zmienia się sposób przetwarzania danych. Aktualna wersja
            jest zawsze pod tym adresem, z numerem wersji i datą obowiązywania na górze strony.
          </p>
        </Section>

        <footer className="mt-12 border-t border-border pt-4 text-[12px] leading-relaxed text-muted">
          {LEGAL.controllerFullName}, {LEGAL.controllerAddress} · {LEGAL.registryCourt} · KRS{" "}
          {LEGAL.krs} · NIP {LEGAL.nip} · REGON {LEGAL.regon} · kapitał zakładowy {LEGAL.shareCapital}
        </footer>
      </article>
    </main>
  );
}
