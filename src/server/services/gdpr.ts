import { prisma } from "@/lib/prisma";
import {
  CLIENT_RETENTION_YEARS,
  PROSPECT_REVIEW_YEARS,
  RETENTION_DAYS,
} from "@/lib/retention";
import { queueGooglePush } from "@/server/services/googleCalendar";
import { todayLocal, zonedToInstant } from "@/lib/recurrence";
import { audit } from "@/server/services/audit";

/**
 * RODO — realizacja praw podmiotow danych (spec 10).
 *
 * Aplikacja przetwarza trzy kategorie osob:
 *  1. **konta pracownikow** — imie, nazwisko, e-mail, stanowisko, stawka;
 *     podstawa: umowa i prawnie uzasadniony interes administratora,
 *  2. **kontakty po stronie klienta** — imie, nazwisko, stanowisko, e-mail,
 *     telefon; podstawa: prawnie uzasadniony interes (realizacja i rozliczenie
 *     projektu, art. 6 ust. 1 lit. f),
 *  3. **eksperci zewnetrzni** — imie, nazwisko, firma, kontakt, stawka; podstawa:
 *     umowa i prawnie uzasadniony interes.
 *
 * Dane firmowe klienta (nazwa, NIP, KRS, adres siedziby) nie sa danymi osobowymi
 * dla spolek prawa handlowego, ale sa nimi dla jednoosobowej dzialalnosci —
 * dlatego traktujemy je tak samo.
 *
 * ── Dlaczego anonimizacja, a nie usuniecie ─────────────────────────────────
 * Twarde skasowanie klienta zabraloby rentownosc projektow, ktore juz sie
 * rozliczyly, a wpisy czasu i faktury podlegaja odrebnym terminom przechowywania
 * (ustawa o rachunkowosci — 5 lat). Zastepujemy wiec dane osobowe znacznikami,
 * zostawiajac rekordy finansowe i statystyczne bez mozliwosci powiazania z osoba.
 */

// Okresy przechowywania mieszkaja w `lib/retention` — cytuje je takze polityka prywatnosci.
export { CLIENT_RETENTION_YEARS, PROSPECT_REVIEW_YEARS, RETENTION_DAYS };

// ═══════════════════════════════════════════════════════════════════════════
//  PRAWO DOSTEPU I PRZENOSZENIA (art. 15 i 20)
// ═══════════════════════════════════════════════════════════════════════════

export type ExportSubject = "USER" | "CLIENT" | "CONTACT" | "EXPERT";

/**
 * Komplet danych podmiotu w formacie nadajacym sie do odczytu maszynowego.
 * Nie zawiera hashy hasel ani tokenow — to sekrety uwierzytelniajace, nie dane
 * podmiotu, a ich wydanie byloby samo w sobie zagrozeniem.
 */
export async function exportUserData(userId: string) {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: {
      id: true,
      email: true,
      fullName: true,
      role: true,
      position: true,
      fte: true,
      hourlyRate: true,
      theme: true,
      defaultView: true,
      urgentDays: true,
      isActive: true,
      lastLoginAt: true,
      createdAt: true,
      anonymizedAt: true,
      // Art. 15: osoba dowiaduje sie, ze weryfikacja jest wlaczona i od kiedy.
      // Sekretu i skrotow kodow zapasowych nie wydajemy — to dane uwierzytelniajace.
      totpEnabledAt: true,
    },
  });
  if (!user) return null;

  const [
    tasks,
    timeLogs,
    comments,
    notes,
    teamNotes,
    improvements,
    notifications,
    ownedProjects,
    objectives,
    checkIns,
    kpiEntries,
    collaborations,
    createdTasks,
    memberships,
    loginAttempts,
    authTokens,
    googleCalendar,
    activity,
    requests,
  ] = await Promise.all([
      prisma.task.findMany({
        where: { assigneeId: userId },
        select: { code: true, title: true, status: true, dueDate: true, createdAt: true },
      }),
      prisma.timeLog.findMany({
        where: { userId },
        select: { hours: true, workDate: true, note: true, createdAt: true },
      }),
      prisma.comment.findMany({
        where: { authorId: userId },
        select: { body: true, createdAt: true },
      }),
      prisma.meetingNote.findMany({
        where: { authorId: userId },
        select: { title: true, meetingDate: true, content: true, attendees: true },
      }),
      prisma.note.findMany({
        where: { authorId: userId },
        select: {
          title: true,
          body: true,
          createdAt: true,
          task: { select: { code: true } },
          project: { select: { code: true } },
        },
      }),
      prisma.improvement.findMany({
        where: { authorId: userId },
        select: { title: true, body: true, status: true, createdAt: true },
      }),
      prisma.notification.findMany({
        where: { userId },
        select: { kind: true, title: true, body: true, createdAt: true },
      }),
      prisma.project.findMany({
        where: { ownerId: userId },
        select: { code: true, name: true, status: true },
      }),
      // Cele i KPI: komentarze w check-inach i wpisach to tresc autorstwa osoby.
      prisma.objective.findMany({
        where: { ownerId: userId },
        select: { title: true, periodStart: true, periodEnd: true, status: true },
      }),
      prisma.keyResultCheckIn.findMany({
        where: { authorId: userId },
        select: { value: true, confidence: true, note: true, createdAt: true },
      }),
      prisma.kpiEntry.findMany({
        where: { authorId: userId },
        select: { date: true, value: true, note: true, createdAt: true },
      }),
      // Zadania, przy ktorych osoba wspolpracuje (poza tymi, za ktore odpowiada).
      prisma.taskCollaborator.findMany({
        where: { userId },
        select: { createdAt: true, task: { select: { code: true, title: true, status: true } } },
      }),
      // Zadania zalozone przez osobe (takze te, ktore przypisala innym).
      prisma.task.findMany({
        where: { createdById: userId },
        select: { code: true, title: true, status: true, createdAt: true },
      }),
      prisma.projectMember.findMany({
        where: { userId },
        select: { role: true, allocation: true, joinedAt: true, leftAt: true, project: { select: { code: true, name: true } } },
      }),
      // Slady bezpieczenstwa to tez dane osoby: adres e-mail i IP przy kazdej probie logowania.
      prisma.loginAttempt.findMany({
        where: { email: user.email },
        select: { ip: true, success: true, createdAt: true },
        orderBy: { createdAt: "desc" },
      }),
      // Tylko metadane linkow — same tokeny sa sekretem i nie istnieja w bazie w jawnej postaci.
      prisma.authToken.findMany({
        where: { userId },
        select: { purpose: true, createdAt: true, expiresAt: true, usedAt: true },
        orderBy: { createdAt: "desc" },
      }),
      // Polaczenie z Kalendarzem Google bez tokenow dostepu.
      prisma.googleCalendarLink.findUnique({
        where: { userId },
        select: { googleEmail: true, scope: true, calendarId: true, lastSyncAt: true, createdAt: true },
      }),
      // Historia dzialan osoby z dziennika audytu (okres retencji dziennika: 2 lata).
      prisma.auditLog.findMany({
        where: { userId },
        select: { action: true, entity: true, entityId: true, createdAt: true },
        orderBy: { createdAt: "desc" },
      }),
      prisma.gdprRequest.findMany({
        where: { subjectType: "USER", subjectId: userId },
        select: { kind: true, status: true, createdAt: true },
      }),
    ]);

  return {
    wygenerowano: new Date().toISOString(),
    podmiot: "konto uzytkownika",
    konto: user,
    projektyProwadzone: ownedProjects,
    zadania: tasks,
    wpisyCzasu: timeLogs,
    komentarze: comments,
    notatkiZeSpotkan: notes,
    notatkiZadanIProjektow: teamNotes,
    zgloszeniaUsprawnien: improvements,
    powiadomienia: notifications,
    celeOkr: objectives,
    checkInyOkr: checkIns,
    wpisyKpi: kpiEntries,
    wspolpracaPrzyZadaniach: collaborations,
    zadaniaZalozone: createdTasks,
    zespolyProjektowe: memberships,
    probyLogowania: loginAttempts,
    linkiLogowaniaIHasla: authTokens,
    kalendarzGoogle: googleCalendar,
    historiaDzialan: activity,
    zadaniaRodo: requests,
  };
}

export async function exportClientData(clientId: string) {
  const client = await prisma.client.findUnique({
    where: { id: clientId },
    include: {
      contacts: true,
      opportunities: {
        select: {
          title: true,
          stage: true,
          status: true,
          serviceType: true,
          value: true,
          probability: true,
          source: true,
          leadDate: true,
          expectedCloseDate: true,
          decisionNote: true,
          lostReason: true,
          notes: true,
          closedAt: true,
          createdAt: true,
        },
      },
      projects: {
        select: {
          code: true,
          name: true,
          serviceType: true,
          status: true,
          startDate: true,
          endDate: true,
          contractValue: true,
        },
      },
      meetingNotes: {
        select: { title: true, meetingDate: true, content: true, attendees: true },
      },
      // Zadania sprzedazowe — opis i komentarze bywaja notatka z rozmowy z klientem.
      tasks: {
        select: {
          code: true,
          kind: true,
          title: true,
          description: true,
          status: true,
          startAt: true,
          dueDate: true,
          location: true,
          contact: { select: { fullName: true } },
          createdAt: true,
          comments: { select: { body: true, createdAt: true } },
          notes: { select: { title: true, body: true, createdAt: true } },
        },
      },
    },
  });
  if (!client) return null;

  return {
    wygenerowano: new Date().toISOString(),
    podmiot: "klient i jego kontakty",
    klient: client,
  };
}

// ═══════════════════════════════════════════════════════════════════════════
//  PRAWO DO USUNIECIA (art. 17)
// ═══════════════════════════════════════════════════════════════════════════

/** Wartosc zastepcza — czytelna dla czlowieka, jednoznacznie nieodwracalna. */
function placeholder(kind: string, id: string): string {
  return `[${kind} zanonimizowany ${id.slice(0, 6)}]`;
}

type Tx = Parameters<Parameters<typeof prisma.$transaction>[0]>[0];

/**
 * Czysci tresc wpisow dziennika audytu o danych rekordach. Dziennik zapisuje zmiany
 * razem z wartosciami (imie, e-mail, telefon, notatki), wiec bez tego dane osoby
 * zanonimizowanej przezywalyby w nim 2 lata — i trafialy do kazdej kopii dziennej.
 * Sam fakt operacji (kto, co, kiedy) zostaje: to slad rozliczalnosci, nie dane podmiotu.
 */
async function scrubAuditMeta(tx: Tx, entity: string, ids: string[]): Promise<number> {
  if (ids.length === 0) return 0;
  const result = await tx.auditLog.updateMany({
    where: { entity, entityId: { in: ids }, meta: { not: null } },
    data: { meta: JSON.stringify({ usunieto: "anonimizacja RODO" }) },
  });
  return result.count;
}

/** Zadania-spotkania i calle danego zbioru — po anonimizacji ich wydarzenia w Google trzeba nadpisac. */
async function scheduledTaskIds(where: { clientId?: string; contactId?: string }): Promise<string[]> {
  const rows = await prisma.task.findMany({
    where: { ...where, kind: { in: ["MEETING", "CALL"] } },
    select: { id: true },
  });
  return rows.map((r) => r.id);
}

/**
 * Anonimizuje konto pracownika. Konto zostaje dezaktywowane, dane osobowe
 * zastapione, a autorstwo wpisow czasu i komentarzy — zachowane, bo bez niego
 * rozliczenie projektow przestaloby sie zgadzac.
 */
export async function anonymizeUser(userId: string): Promise<void> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { id: true, email: true, anonymizedAt: true },
  });
  if (!user) throw new Error("Konto nie istnieje");
  if (user.anonymizedAt) throw new Error("Konto zostalo juz zanonimizowane");

  await prisma.$transaction(async (tx) => {
    // Proby logowania sa kluczowane e-mailem — trzeba je skasowac, zanim
    // podmienimy adres, inaczej zostana w bazie z prawdziwym adresem osoby.
    await tx.loginAttempt.deleteMany({ where: { email: user.email } });
    // Wiszace linki logowania i do hasla — konto bez danych nie moze dac sie przejac.
    await tx.authToken.deleteMany({ where: { userId } });

    await tx.user.update({
      where: { id: userId },
      data: {
        email: `anon-${userId.slice(0, 12)}@usuniete.local`,
        fullName: placeholder("Uzytkownik", userId),
        position: null,
        passwordHash: null,
        calendarToken: null,
        totpSecret: null,
        totpEnabledAt: null,
        totpLastStep: null,
        totpRecoveryCodes: null,
        isActive: false,
        anonymizedAt: new Date(),
      },
    });

    // Tokeny do zewnetrznych uslug musza zniknac razem z kontem.
    await tx.googleCalendarLink.deleteMany({ where: { userId } });
    await tx.notification.deleteMany({ where: { userId } });

    // Dziennik: zmiany konta niosly e-mail, imie, stanowisko i stawke; polaczenie
    // z Google — adres konta Google.
    for (const entity of ["user", "googleCalendar", "calendarToken"]) {
      await scrubAuditMeta(tx, entity, [userId]);
    }
  });
}

/**
 * Anonimizuje klienta wraz z kontaktami. Projekty, wpisy czasu i wartosci umow
 * zostaja — sluza rozliczeniu i sprawozdawczosci, a po anonimizacji nie da sie
 * ich powiazac z konkretna firma ani osoba.
 */
export async function anonymizeClient(clientId: string): Promise<{ contacts: number }> {
  const client = await prisma.client.findUnique({
    where: { id: clientId },
    select: { id: true, anonymizedAt: true },
  });
  if (!client) throw new Error("Klient nie istnieje");
  if (client.anonymizedAt) throw new Error("Klient zostal juz zanonimizowany");

  const googleTaskIds = await scheduledTaskIds({ clientId });

  const result = await prisma.$transaction(async (tx) => {
    await tx.client.update({
      where: { id: clientId },
      data: {
        name: placeholder("Klient", clientId),
        nip: null,
        krs: null,
        regon: null,
        address: null,
        city: null,
        website: null,
        notes: null,
        industry: null,
        status: "UTRACONY",
        anonymizedAt: new Date(),
      },
    });

    const contacts = await tx.clientContact.findMany({
      where: { clientId },
      select: { id: true },
    });
    for (const contact of contacts) {
      await tx.clientContact.update({
        where: { id: contact.id },
        data: {
          fullName: placeholder("Kontakt", contact.id),
          position: null,
          email: null,
          phone: null,
          notes: null,
          anonymizedAt: new Date(),
        },
      });
    }

    // Notatki ze spotkan niosa nazwiska uczestnikow i tresc rozmow.
    await tx.meetingNote.updateMany({
      where: { clientId },
      data: { attendees: null, content: null },
    });

    // Zadania sprzedazowe tak samo jak notatki: tytul zostaje (historia pracy),
    // opis i komentarze — czesto streszczenie rozmowy z osoba z firmy — znikaja.
    // Miejsce spotkania / numer do callu bywa prywatnym telefonem albo adresem.
    await tx.task.updateMany({ where: { clientId }, data: { description: null, location: null } });
    await tx.comment.updateMany({
      where: { task: { clientId } },
      data: { body: "[treść usunięta — anonimizacja klienta]", mentions: null },
    });
    await tx.note.updateMany({
      where: { task: { clientId } },
      data: { title: null, body: "[treść usunięta — anonimizacja klienta]" },
    });

    // Szanse sprzedazowe: notatki, uzasadnienie decyzji i powod przegranej to zwykle
    // opis rozmow z konkretnymi osobami. Tytul, etap i wartosc zostaja dla statystyk.
    await tx.opportunity.updateMany({
      where: { clientId },
      data: { notes: null, decisionNote: null, lostReason: null },
    });

    // Dziennik audytu: zmiany klienta, kontaktow, szans, notatek i zadan niosly ich tresc.
    const [opportunities, notes, tasks, taskNotes] = await Promise.all([
      tx.opportunity.findMany({ where: { clientId }, select: { id: true } }),
      tx.meetingNote.findMany({ where: { clientId }, select: { id: true } }),
      tx.task.findMany({ where: { clientId }, select: { id: true } }),
      tx.note.findMany({ where: { task: { clientId } }, select: { id: true } }),
    ]);
    const ids = (rows: { id: string }[]) => rows.map((r) => r.id);
    let auditScrubbed = await scrubAuditMeta(tx, "client", [clientId]);
    auditScrubbed += await scrubAuditMeta(tx, "contact", ids(contacts));
    auditScrubbed += await scrubAuditMeta(tx, "opportunity", ids(opportunities));
    auditScrubbed += await scrubAuditMeta(tx, "meetingNote", ids(notes));
    auditScrubbed += await scrubAuditMeta(tx, "task", ids(tasks));
    auditScrubbed += await scrubAuditMeta(tx, "note", ids(taskNotes));

    return { contacts: contacts.length, auditScrubbed };
  });

  // Spotkania i calle w Kalendarzu Google niosly nazwe klienta i miejsce — nadpisujemy je
  // stanem po anonimizacji (po odpowiedzi, przez kolejke wypychania).
  queueGooglePush(googleTaskIds);
  return result;
}

// ── Pojedyncza osoba kontaktowa ─────────────────────────────────────────────

/**
 * Dane jednej osoby kontaktowej (art. 15) — bez reszty klienta. Eksport calego klienta
 * dla osoby z jego firmy ujawnialby dane jej wspolpracownikow.
 */
export async function exportContactData(contactId: string) {
  const contact = await prisma.clientContact.findUnique({
    where: { id: contactId },
    select: {
      id: true,
      fullName: true,
      position: true,
      email: true,
      phone: true,
      decisionLevel: true,
      isPrimary: true,
      notes: true,
      createdAt: true,
      updatedAt: true,
      anonymizedAt: true,
      client: { select: { name: true } },
    },
  });
  if (!contact) return null;

  // Spotkania i calle z ta osoba oraz notatki, w ktorych wystepuje z imienia i nazwiska.
  const [meetings, notes] = await Promise.all([
    prisma.task.findMany({
      where: { contactId },
      select: { code: true, kind: true, title: true, startAt: true, dueDate: true, location: true, status: true },
    }),
    prisma.meetingNote.findMany({
      where: { attendees: { contains: contact.fullName, mode: "insensitive" } },
      select: { title: true, meetingDate: true, attendees: true },
    }),
  ]);

  return {
    wygenerowano: new Date().toISOString(),
    podmiot: "osoba kontaktowa klienta",
    kontakt: contact,
    spotkaniaICalle: meetings,
    notatkiZeSpotkan: notes,
  };
}

/**
 * Anonimizuje jedna osobe kontaktowa — na jej zadanie, bez ruszania klienta i innych
 * osob z firmy. Spotkania zostaja (historia pracy), znika miejsce spotkania i nazwisko
 * z list uczestnikow notatek.
 */
export async function anonymizeContact(contactId: string): Promise<{ notes: number }> {
  const contact = await prisma.clientContact.findUnique({
    where: { id: contactId },
    select: { id: true, fullName: true, anonymizedAt: true },
  });
  if (!contact) throw new Error("Kontakt nie istnieje");
  if (contact.anonymizedAt) throw new Error("Kontakt zostal juz zanonimizowany");

  const googleTaskIds = await scheduledTaskIds({ contactId });
  const label = placeholder("Kontakt", contactId);

  const result = await prisma.$transaction(async (tx) => {
    await tx.clientContact.update({
      where: { id: contactId },
      data: {
        fullName: label,
        position: null,
        email: null,
        phone: null,
        notes: null,
        anonymizedAt: new Date(),
      },
    });
    await tx.task.updateMany({ where: { contactId }, data: { location: null } });

    // Lista uczestnikow notatki to wolny tekst — podmieniamy pelne imie i nazwisko.
    // Odmienione formy w tresci notatek trzeba przejrzec recznie (opisane w RODO.md).
    const notes = await tx.meetingNote.findMany({
      where: { attendees: { contains: contact.fullName, mode: "insensitive" } },
      select: { id: true, attendees: true },
    });
    const pattern = new RegExp(contact.fullName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "gi");
    for (const note of notes) {
      await tx.meetingNote.update({
        where: { id: note.id },
        data: { attendees: (note.attendees ?? "").replace(pattern, label) },
      });
    }

    await scrubAuditMeta(tx, "contact", [contactId]);
    return { notes: notes.length };
  });

  queueGooglePush(googleTaskIds);
  return result;
}

// ── Ekspert zewnetrzny ──────────────────────────────────────────────────────

/** Dane eksperta zewnetrznego (art. 15 i 20) — osoba fizyczna, czesto jednoosobowa firma. */
export async function exportExpertData(expertId: string) {
  const expert = await prisma.externalExpert.findUnique({
    where: { id: expertId },
    select: {
      id: true,
      fullName: true,
      specialty: true,
      company: true,
      email: true,
      phone: true,
      hourlyRate: true,
      availability: true,
      rating: true,
      notes: true,
      isActive: true,
      createdAt: true,
      updatedAt: true,
      anonymizedAt: true,
      assignments: { select: { createdAt: true, project: { select: { code: true, name: true } } } },
      tasks: { select: { code: true, title: true, status: true, dueDate: true } },
    },
  });
  if (!expert) return null;
  return { wygenerowano: new Date().toISOString(), podmiot: "ekspert zewnetrzny", ekspert: expert };
}

/**
 * Anonimizuje eksperta. Przypisania do projektow i zadania zostaja — sluza rozliczeniu
 * projektow — ale nie da sie ich juz powiazac z osoba.
 */
export async function anonymizeExpert(expertId: string): Promise<void> {
  const expert = await prisma.externalExpert.findUnique({
    where: { id: expertId },
    select: { id: true, anonymizedAt: true },
  });
  if (!expert) throw new Error("Ekspert nie istnieje");
  if (expert.anonymizedAt) throw new Error("Ekspert zostal juz zanonimizowany");

  await prisma.$transaction(async (tx) => {
    await tx.externalExpert.update({
      where: { id: expertId },
      data: {
        fullName: placeholder("Ekspert", expertId),
        company: null,
        email: null,
        phone: null,
        notes: null,
        rating: null,
        availability: "NIEDOSTEPNY",
        isActive: false,
        anonymizedAt: new Date(),
      },
    });
    await scrubAuditMeta(tx, "expert", [expertId]);
  });
}

// ═══════════════════════════════════════════════════════════════════════════
//  RETENCJA (art. 5 ust. 1 lit. e)
// ═══════════════════════════════════════════════════════════════════════════

export type CleanupResult = {
  loginAttempts: number;
  authTokens: number;
  notifications: number;
  auditLog: number;
  clientsFlagged: number;
  clientsOverdue: string[];
  /** Potencjalni klienci bez projektu i bez ruchu od PROSPECT_REVIEW_YEARS lat. */
  prospectsForReview: string[];
};

function daysAgo(days: number): Date {
  return new Date(Date.now() - days * 86_400_000);
}

/**
 * Sprzatanie retencyjne. Kasuje slady techniczne, ktore przekroczyly swoj okres,
 * i wylicza date konca retencji klientom po zamknieciu ostatniego projektu.
 *
 * Klientow **nie anonimizuje automatycznie** — decyzja o usunieciu danych
 * kontrahenta ma skutki umowne i ksiegowe, wiec zostaje przy czlowieku.
 * Zamiast tego zwraca liste przeterminowanych do rozpatrzenia.
 */
export async function runRetentionCleanup(): Promise<CleanupResult> {
  const [loginAttempts, notifications, auditLog, authTokens] = await Promise.all([
    prisma.loginAttempt.deleteMany({
      where: { createdAt: { lt: daysAgo(RETENTION_DAYS.loginAttempts) } },
    }),
    prisma.notification.deleteMany({
      where: { readAt: { not: null, lt: daysAgo(RETENTION_DAYS.readNotifications) } },
    }),
    prisma.auditLog.deleteMany({
      where: { createdAt: { lt: daysAgo(RETENTION_DAYS.auditLog) } },
    }),
    prisma.authToken.deleteMany({
      where: { expiresAt: { lt: daysAgo(RETENTION_DAYS.authTokens) } },
    }),
  ]);

  // Klient bez aktywnych projektow: okres retencji liczy sie od ostatniego zamkniecia.
  const candidates = await prisma.client.findMany({
    where: { anonymizedAt: null, retentionUntil: null },
    select: {
      id: true,
      name: true,
      projects: { select: { status: true, closedAt: true, updatedAt: true } },
    },
  });

  let clientsFlagged = 0;
  for (const client of candidates) {
    if (client.projects.length === 0) continue;
    if (client.projects.some((p) => p.status !== "CLOSED")) continue;

    const lastClosed = client.projects
      .map((p) => p.closedAt ?? p.updatedAt)
      .sort((a, b) => b.getTime() - a.getTime())[0];

    const until = new Date(lastClosed);
    until.setFullYear(until.getFullYear() + CLIENT_RETENTION_YEARS);

    await prisma.client.update({ where: { id: client.id }, data: { retentionUntil: until } });
    clientsFlagged += 1;
  }

  const overdue = await prisma.client.findMany({
    where: { anonymizedAt: null, retentionUntil: { lt: new Date() } },
    select: { id: true, name: true },
  });

  // Lead bez projektu nie ma daty zamkniecia, od ktorej liczy sie 5 lat — bez tego
  // lezalby w bazie bez konca. Brak ruchu przez PROSPECT_REVIEW_YEARS lat = przeglad.
  const cutoff = new Date();
  cutoff.setFullYear(cutoff.getFullYear() - PROSPECT_REVIEW_YEARS);
  const stale = { none: { updatedAt: { gte: cutoff } } };
  const prospects = await prisma.client.findMany({
    where: {
      anonymizedAt: null,
      projects: { none: {} },
      updatedAt: { lt: cutoff },
      opportunities: stale,
      tasks: stale,
      meetingNotes: stale,
      contacts: stale,
    },
    select: { id: true, name: true },
  });

  return {
    loginAttempts: loginAttempts.count,
    authTokens: authTokens.count,
    notifications: notifications.count,
    auditLog: auditLog.count,
    clientsFlagged,
    clientsOverdue: overdue.map((c) => `${c.name} (${c.id})`),
    prospectsForReview: prospects.map((c) => `${c.name} (${c.id})`),
  };
}

/**
 * Wpis do dziennika po sprzataniu — same liczby. Nazwy klientow do przegladu (u jednoosobowych
 * firm to dane osobowe) Administrator widzi w panelu; nie musza lezec w dzienniku 2 lata.
 */
export function cleanupAuditMeta(result: CleanupResult, trigger: "automatyczne" | "reczne" | "harmonogram") {
  return {
    wyzwalacz: trigger,
    loginAttempts: result.loginAttempts,
    authTokens: result.authTokens,
    notifications: result.notifications,
    auditLog: result.auditLog,
    clientsFlagged: result.clientsFlagged,
    clientsOverdue: result.clientsOverdue.length,
    prospectsForReview: result.prospectsForReview.length,
  };
}

const RETENTION_CHECK_MS = 10 * 60_000;
let lastRetentionCheck = 0;
let retentionRunning: Promise<CleanupResult | null> | null = null;

/**
 * Sprzatanie retencyjne raz dziennie, wyzwalane zwyklym ruchem w aplikacji — jak kopia
 * dzienna. Plan free Rendera nie ma crona, wiec bez tego retencja dzialala tylko po
 * kliknieciu w panelu, czyli w praktyce wcale. Dlawione do jednego sprawdzenia na
 * 10 minut na proces; "juz dzis bylo" rozpoznajemy po wpisie w dzienniku.
 */
export async function ensureDailyRetention(): Promise<CleanupResult | null> {
  if (retentionRunning) return retentionRunning;
  if (Date.now() - lastRetentionCheck < RETENTION_CHECK_MS) return null;
  lastRetentionCheck = Date.now();

  retentionRunning = (async () => {
    const startOfDay = zonedToInstant(todayLocal(), "00:00");
    const done = await prisma.auditLog.findFirst({
      where: { action: "GDPR_CLEANUP", createdAt: { gte: startOfDay } },
      select: { id: true },
    });
    if (done) return null;

    const result = await runRetentionCleanup();
    await audit(null, "GDPR_CLEANUP", "retention", null, cleanupAuditMeta(result, "automatyczne"));
    return result;
  })().finally(() => {
    retentionRunning = null;
  });
  return retentionRunning;
}

/** Zapis zadania podmiotu danych — obowiazek udokumentowania (art. 12 ust. 3). */
export async function logGdprRequest(params: {
  kind: "EXPORT" | "ERASURE";
  subjectType: "USER" | "CLIENT" | "CONTACT" | "EXPERT";
  subjectId: string;
  subjectLabel: string;
  requestedById: string | null;
  note?: string;
}): Promise<void> {
  await prisma.gdprRequest.create({
    data: {
      kind: params.kind,
      subjectType: params.subjectType,
      subjectId: params.subjectId,
      subjectLabel: params.subjectLabel,
      requestedById: params.requestedById,
      note: params.note ?? null,
    },
  });
}
