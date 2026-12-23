import { z } from "zod";
import {
  BILLING_MODELS,
  BILLING_PERIODS,
  PHASES,
  PRIORITIES,
  PROJECT_STATUSES,
  RAG_STATUSES,
  ROLES,
  SERVICE_TYPES,
  TASK_STATUSES,
  TASK_KINDS,
  CLIENT_STATUSES,
  CLIENT_SEGMENTS,
  AGREEMENT_STATUSES,
  OPPORTUNITY_STAGES,
  IMPROVEMENT_STATUSES,
  PROJECT_MEMBER_ROLES,
  WIN_FACTORS,
  LOSS_FACTORS,
  LEAD_SOURCES,
  KPI_CATEGORIES,
  KPI_PERIODS,
  KPI_DIRECTIONS,
  KPI_AGGREGATIONS,
  MANUAL_KPI_UNITS,
  OBJECTIVE_STATUSES,
  KEY_RESULT_KINDS,
  CHECKIN_CONFIDENCE,
} from "@/lib/domain";
import { METRIC_KEYS, MANUAL_METRIC } from "@/lib/kpi";
import { MAX_COUNT, MAX_INTERVAL, RECURRENCE_FREQUENCIES } from "@/lib/recurrence";

/**
 * Walidacja wejscia API.
 *
 * ── Zasada, ktora rzadzi calym plikiem ──────────────────────────────────────
 * Schematy aktualizacji (PATCH) NIE MOGA wstawiac wartosci domyslnych ani
 * zamieniac pominietych pol na `null`. Trasy PATCH robia `prisma.update({ data })`,
 * wiec kazde pole obecne w wyniku parsowania zostaje zapisane do bazy. Gdyby
 * pominiete pole stawalo sie `null` albo dostawalo `.default()`, zwykla zmiana
 * statusu kasowalaby priorytet, stawke godzinowa albo tresc notatki.
 *
 * Stad dwie reguly:
 *  1. Pola opcjonalne zostawiaja `undefined` nietkniete — transformacja dotyczy
 *     wylacznie wartosci faktycznie przyslanych (`null` albo pusty string).
 *  2. Wartosci domyslne (`.default(...)`) zyja wylacznie w schematach tworzenia.
 *     Schematy aktualizacji buduje sie z tego samego zestawu pol, ale bez domyslnych.
 *
 * `.partial()` w Zod 4 NIE zdejmuje `.default()` — dlatego nie da sie zrobic
 * `createSchema.partial()` i uznac sprawy za zalatwiona.
 */

/** Tekst opcjonalny: pominiete pole zostaje pominiete, jawny null/"" daje null. */
const optionalText = z
  .union([z.string().trim().max(5000), z.null()])
  .optional()
  .transform((v) => (v === undefined ? undefined : v === null || v === "" ? null : v));

/** Kwota opcjonalna — przyjmuje liczbe, string z przecinkiem albo null. */
const optionalMoney = z
  .union([z.number(), z.string(), z.null()])
  .optional()
  .transform((v) => {
    if (v === undefined) return undefined;
    if (v === null || v === "") return null;
    const n = typeof v === "number" ? v : Number(String(v).replace(/\s/g, "").replace(",", "."));
    return Number.isFinite(n) ? n : null;
  });

/** Data opcjonalna. */
const optionalDate = z
  .union([z.string().min(1), z.date(), z.null()])
  .optional()
  .transform((v) => (v === undefined ? undefined : v === null || v === "" ? null : new Date(v)))
  .refine((v) => v === undefined || v === null || isSaneDate(v), {
    message: "Nieprawidlowa data",
  });

/**
 * Zakres akceptowanych dat. Bez gornej granicy wpis czasu z roku 2099 zapisywal
 * sie bez slowa i na zawsze wypadal poza kazde okno raportowania.
 */
const MIN_DATE = new Date("2000-01-01");
const MAX_DATE = new Date("2100-01-01");

function isSaneDate(d: Date): boolean {
  return !Number.isNaN(d.getTime()) && d >= MIN_DATE && d < MAX_DATE;
}

/** Data wymagana. Zly format konczy sie 422, nie 500 z Prismy. */
const requiredDate = z
  .union([z.string().min(1), z.date()])
  .transform((v) => new Date(v))
  .refine(isSaneDate, { message: "Nieprawidlowa data" });

/**
 * Data opcjonalna, ale **nie** nullowalna — do pol, ktore w bazie sa wymagane.
 * Mozna ich nie przysylac przy PATCH, ale nie mozna ich wyczyscic.
 */
const optionalRequiredDate = z
  .union([z.string().min(1), z.date()])
  .optional()
  .transform((v) => (v === undefined ? undefined : new Date(v)))
  .refine((v) => v === undefined || isSaneDate(v), { message: "Nieprawidlowa data" });

/** Odwolanie do rekordu: id albo jawne odpiecie przez null. */
const optionalRef = z
  .union([z.string().min(1), z.null()])
  .optional()
  .transform((v) => (v === undefined ? undefined : v === null || v === "" ? null : v));

/**
 * Odrzuca cialo, ktore po walidacji nie niesie zadnego pola.
 * Bez tego zniekształcone zadanie (parseBody zamienia zly JSON na `{}`)
 * przechodzilo jako poprawny, pusty PATCH.
 */
function nonEmptyPatch<T extends z.ZodTypeAny>(schema: T) {
  return schema.refine(
    (value) => value !== null && typeof value === "object" && Object.keys(value).length > 0,
    { message: "Zadanie nie zawiera zadnych pol do zapisania" },
  );
}

// ═══════════════════════════════════════════════════════════════════════════
//  PROJEKTY
// ═══════════════════════════════════════════════════════════════════════════

/** Pola karty projektu — bez wartosci domyslnych, wspolne dla create i update. */
const projectFields = {
  name: z.string().trim().min(3, "Nazwa projektu ma minimum 3 znaki").max(160),
  clientId: z.string().min(1, "Wybierz klienta"),
  serviceType: z.enum(SERVICE_TYPES),
  ownerId: optionalRef,
  phase: z.enum(PHASES),
  status: z.enum(PROJECT_STATUSES),
  description: optionalText,
  startDate: optionalDate,
  endDate: optionalDate,
  budget: optionalMoney,
  contractValue: optionalMoney,
  quotedValue: optionalMoney,
  billingModel: z.enum(BILLING_MODELS),
  billingPeriod: z.union([z.enum(BILLING_PERIODS), z.null()]).optional(),
  recurringAmount: optionalMoney,
  billingStartDate: optionalDate,
  billingEndDate: optionalDate,
  noticePeriodDays: z.union([z.number().int().min(0).max(365), z.null()]).optional(),
};

/**
 * Abonament bez okresu rozliczeniowego albo bez kwoty to nie abonament —
 * nie da sie z niego policzyc ani przychodu, ani wartosci miesiecznej.
 */
function requireRecurringFields<T extends { billingModel?: string; billingPeriod?: unknown; recurringAmount?: unknown }>(
  value: T,
): boolean {
  if (value.billingModel !== "ABONAMENT") return true;
  return !!value.billingPeriod && typeof value.recurringAmount === "number";
}

export const projectCreateSchema = z
  .object({
    ...projectFields,
    phase: projectFields.phase.default("EXPLORE"),
    status: projectFields.status.default("ACTIVE"),
    billingModel: projectFields.billingModel.default("JEDNORAZOWY"),
  })
  .refine(requireRecurringFields, {
    message: "Abonament wymaga okresu rozliczeniowego i kwoty za okres",
    path: ["recurringAmount"],
  });

export const projectUpdateSchema = nonEmptyPatch(
  z
    .object({
      ...projectFields,
      ragStatus: z.enum(RAG_STATUSES),
      // Tylko w edycji: flage "do uzupełnienia" ustawia zamkniecie szansy, gasi opiekun.
      needsSetup: z.boolean(),
    })
    .partial(),
).refine(requireRecurringFields, {
  message: "Abonament wymaga okresu rozliczeniowego i kwoty za okres",
  path: ["recurringAmount"],
});

// ═══════════════════════════════════════════════════════════════════════════
//  ZADANIA
// ═══════════════════════════════════════════════════════════════════════════

const taskFields = {
  title: z.string().trim().min(3, "Tytul zadania ma minimum 3 znaki").max(200),
  description: optionalText,
  status: z.enum(TASK_STATUSES),
  priority: z.enum(PRIORITIES),
  assigneeId: optionalRef,
  expertId: optionalRef,
  stageId: optionalRef,
  estimatedHours: z.union([z.number().min(0).max(1000), z.null()]).optional(),
  dueDate: optionalDate,
  kind: z.enum(TASK_KINDS),
  /** Poczatek ("od"); koniec / termin ("do") to `dueDate`. */
  startAt: optionalDate,
  /** Czy daty niosa godziny. Bez godzin liczy sie sam dzien. */
  hasTime: z.boolean(),
  location: z
    .union([z.string().trim().max(500), z.null()])
    .optional()
    .transform((v) => (v === undefined ? undefined : v === null || v === "" ? null : v)),
  /** Osoba kontaktowa klienta — tylko przy zadaniu sprzedazowym. */
  contactId: optionalRef,
};

/** Dzien "RRRR-MM-DD", ktory naprawde istnieje (bez 30 lutego). */
const ymdDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Data w formacie RRRR-MM-DD")
  .refine((v) => {
    const d = new Date(`${v}T00:00:00.000Z`);
    return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v && isSaneDate(d);
  }, "Nieprawidlowa data");

/**
 * Regula powtarzania. Dni tygodnia maja sens tylko przy WEEKLY — przy innych
 * czestotliwosciach sa zdejmowane. Koniec: data albo liczba wystapien, nie oba.
 */
export const recurrenceSchema = z
  .object({
    frequency: z.enum(RECURRENCE_FREQUENCIES),
    interval: z.number().int().min(1).max(MAX_INTERVAL).default(1),
    weekdays: z.array(z.number().int().min(1).max(7)).max(7).nullable().optional(),
    until: ymdDate.nullable().optional(),
    count: z
      .number()
      .int()
      .min(2, "Seria ma co najmniej 2 wystapienia")
      .max(MAX_COUNT, `Najwyzej ${MAX_COUNT} wystapien`)
      .nullable()
      .optional(),
  })
  .refine((r) => !(r.until && r.count), {
    message: "Koniec serii: data albo liczba wystapien, nie oba naraz",
    path: ["count"],
  })
  .transform((r) => ({
    frequency: r.frequency,
    interval: r.interval,
    weekdays:
      r.frequency === "WEEKLY" && r.weekdays?.length
        ? [...new Set(r.weekdays)].sort((a, b) => a - b)
        : null,
    until: r.until ?? null,
    count: r.count ?? null,
  }));

/**
 * Zadanie nalezy do projektu ALBO do klienta z CRM (opcjonalnie do jego szansy).
 * Przy szansie wystarczy `opportunityId` — klienta trasa bierze z szansy.
 * Kontekstu nie zmienia sie pozniej, dlatego nie ma go w schemacie aktualizacji.
 */
export const taskCreateSchema = z
  .object({
    ...taskFields,
    projectId: optionalRef,
    clientId: optionalRef,
    opportunityId: optionalRef,
    collaboratorIds: z.array(z.string().min(1)).max(20).optional(),
    /** Powtarzanie — pierwsze wystapienie to samo zakladane zadanie, wymaga terminu. */
    recurrence: recurrenceSchema.nullable().optional(),
    status: taskFields.status.default("TODO"),
    priority: taskFields.priority.default("MEDIUM"),
    kind: taskFields.kind.default("TASK"),
    hasTime: taskFields.hasTime.default(false),
  })
  .refine((d) => !!d.projectId !== !!(d.clientId || d.opportunityId), {
    message: "Zadanie nalezy do projektu albo do klienta / szansy z CRM",
    path: ["projectId"],
  });

export const taskUpdateSchema = nonEmptyPatch(z.object(taskFields).partial());

export const taskCollaboratorSchema = z.object({
  userId: z.string().min(1, "Wskaz wspolpracownika"),
});

// ═══════════════════════════════════════════════════════════════════════════
//  HARMONOGRAM
// ═══════════════════════════════════════════════════════════════════════════

export const stageCreateSchema = z
  .object({
    projectId: z.string().min(1),
    name: z.string().trim().min(2).max(160),
    phase: z.enum(PHASES).default("EXPLORE"),
    startDate: requiredDate,
    endDate: requiredDate,
    progress: z.number().int().min(0).max(100).default(0),
  })
  .refine((v) => v.endDate >= v.startDate, {
    message: "Data konca etapu nie moze byc wczesniejsza niz start",
    path: ["endDate"],
  });

export const stageUpdateSchema = nonEmptyPatch(
  z
    .object({
      name: z.string().trim().min(2).max(160),
      phase: z.enum(PHASES),
      startDate: optionalDate,
      endDate: optionalDate,
      progress: z.number().int().min(0).max(100),
    })
    .partial(),
);

// ═══════════════════════════════════════════════════════════════════════════
//  CHECKLISTA PROJEKTU
// ═══════════════════════════════════════════════════════════════════════════

/** Pola pozycji checklisty — bez wartosci domyslnych, wspolne dla create i update. */
const checklistFields = {
  label: z.string().trim().min(2, "Pozycja checklisty ma minimum 2 znaki").max(300),
  phase: z.enum(PHASES),
};

/** Bez fazy pozycja trafia do biezacej fazy projektu — ustala to trasa, nie schemat. */
export const checklistItemCreateSchema = z.object({
  projectId: z.string().min(1),
  label: checklistFields.label,
  phase: checklistFields.phase.optional(),
});

export const checklistItemUpdateSchema = nonEmptyPatch(
  z.object({ ...checklistFields, isDone: z.boolean() }).partial(),
);

// ═══════════════════════════════════════════════════════════════════════════
//  WPISY CZASU
// ═══════════════════════════════════════════════════════════════════════════

export const timeLogCreateSchema = z.object({
  taskId: optionalRef,
  projectId: z.string().min(1),
  hours: z.number().positive("Liczba godzin musi byc dodatnia").max(24),
  /**
   * Data pracy nie moze byc z przyszlosci — nie da sie zarejestrowac czasu,
   * ktorego sie jeszcze nie przepracowalo. Ogolne granice dat sa za luzne:
   * wpis z 2099 przechodzil i na zawsze wypadal poza kazde okno raportowania.
   * Tolerancja jednego dnia obsluguje roznice stref czasowych.
   */
  workDate: requiredDate.refine((d) => d.getTime() <= Date.now() + 86_400_000, {
    message: "Data pracy nie moze byc z przyszlosci",
  }),
  note: optionalText,
});

// ═══════════════════════════════════════════════════════════════════════════
//  CRM
// ═══════════════════════════════════════════════════════════════════════════

const clientFields = {
  name: z.string().trim().min(2).max(160),
  industry: optionalText,
  segment: z.enum(CLIENT_SEGMENTS),
  status: z.enum(CLIENT_STATUSES),
  nip: z
    .union([z.string().trim().regex(/^\d{10}$/, "NIP to 10 cyfr"), z.literal(""), z.null()])
    .optional()
    .transform((v) => (v === undefined ? undefined : v === null || v === "" ? null : v)),
  krs: optionalText,
  regon: optionalText,
  address: optionalText,
  city: optionalText,
  website: optionalText,
  notes: optionalText,
  /** Opiekun klienta — domyslny wykonawca zadan z karty klienta. */
  ownerId: optionalRef,
};

export const clientCreateSchema = z.object({
  ...clientFields,
  segment: clientFields.segment.default("STANDARDOWY"),
  status: clientFields.status.default("PROSPEKT"),
});

/**
 * Umowa i NDA sa tylko w schemacie edycji: przy zakladaniu klienta nie ma jeszcze
 * opiekuna, ktory moglby je potwierdzic. Kto moze je zmienic — trasa PATCH.
 */
export const clientUpdateSchema = nonEmptyPatch(
  z
    .object({
      ...clientFields,
      contractStatus: z.enum(AGREEMENT_STATUSES),
      ndaStatus: z.enum(AGREEMENT_STATUSES),
    })
    .partial(),
);

const contactFields = {
  fullName: z.string().trim().min(2).max(160),
  position: optionalText,
  email: z
    .union([z.string().email("Nieprawidlowy e-mail"), z.literal(""), z.null()])
    .optional()
    .transform((v) => (v === undefined ? undefined : v === null || v === "" ? null : v)),
  phone: optionalText,
  decisionLevel: z.enum(["DECYDENT", "WPLYWOWY", "OPERACYJNY", "KONTAKT_TECHNICZNY"]),
  isPrimary: z.boolean(),
  notes: optionalText,
};

export const contactCreateSchema = z.object({
  ...contactFields,
  clientId: z.string().min(1),
  decisionLevel: contactFields.decisionLevel.default("OPERACYJNY"),
  isPrimary: contactFields.isPrimary.default(false),
});

export const contactUpdateSchema = nonEmptyPatch(z.object(contactFields).partial());

const opportunityFields = {
  clientId: z.string().min(1),
  title: z.string().trim().min(3).max(200),
  stage: z.enum(OPPORTUNITY_STAGES),
  serviceType: z.union([z.enum(SERVICE_TYPES), z.null()]).optional(),
  value: optionalMoney,
  probability: z.number().int().min(0).max(100),
  expectedCloseDate: optionalDate,
  ownerId: optionalRef,
  notes: optionalText,
  source: z.union([z.enum(LEAD_SOURCES), z.null()]).optional(),
  leadDate: optionalDate,
};

export const opportunityCreateSchema = z.object({
  ...opportunityFields,
  stage: opportunityFields.stage.default("KONSULTACJE"),
  probability: opportunityFields.probability.default(30),
});

export const opportunityUpdateSchema = nonEmptyPatch(
  z
    .object({
      ...opportunityFields,
      status: z.enum(["OPEN", "WON", "LOST"]),
      lostReason: optionalText,
    })
    .partial(),
);

/**
 * Zamkniecie szansy — wygrana albo przegrana wraz z czynnikami decyzji.
 * Osobny schemat, bo to inna operacja niz zwykla edycja: wymaga podania
 * co najmniej jednego czynnika, zeby dane nadawaly sie do analizy.
 */
export const opportunityCloseSchema = z
  .object({
    status: z.enum(["WON", "LOST"]),
    winFactors: z.array(z.enum(WIN_FACTORS)).max(WIN_FACTORS.length).default([]),
    lossFactors: z.array(z.enum(LOSS_FACTORS)).max(LOSS_FACTORS.length).default([]),
    decisionNote: optionalText,
    /**
     * Typ uslugi projektu, ktory powstaje z wygranej. Potrzebny tylko wtedy,
     * gdy szansa go nie ma — inaczej trasa bierze go z karty szansy.
     */
    serviceType: z.enum(SERVICE_TYPES).optional(),
  })
  .refine(
    (v) =>
      v.status === "WON" ? v.winFactors.length > 0 : v.lossFactors.length > 0,
    {
      message: "Wskaz co najmniej jeden czynnik decyzji",
      path: ["winFactors"],
    },
  );

// ═══════════════════════════════════════════════════════════════════════════
//  RYZYKA, KAMIENIE MILOWE
// ═══════════════════════════════════════════════════════════════════════════

const riskFields = {
  title: z.string().trim().min(3).max(200),
  kind: z.enum(["RYZYKO", "PROBLEM"]),
  description: optionalText,
  impact: z.enum(["NISKI", "SREDNI", "WYSOKI"]),
  probability: z.enum(["NISKI", "SREDNI", "WYSOKI"]),
  mitigation: optionalText,
  ownerId: optionalRef,
  status: z.enum(["OPEN", "MITIGATED", "CLOSED"]),
  dueDate: optionalDate,
};

export const riskCreateSchema = z.object({
  ...riskFields,
  projectId: z.string().min(1),
  kind: riskFields.kind.default("RYZYKO"),
  impact: riskFields.impact.default("SREDNI"),
  probability: riskFields.probability.default("SREDNI"),
  status: riskFields.status.default("OPEN"),
});

export const riskUpdateSchema = nonEmptyPatch(z.object(riskFields).partial());

const milestoneFields = {
  name: z.string().trim().min(3).max(200),
  description: optionalText,
  phase: z.enum(PHASES),
  /// Termin jest w bazie wymagany — da sie go przesunac, nie da sie wyczyscic.
  dueDate: optionalRequiredDate,
  /// Odhaczenie jest odwracalne — null cofa realizacje.
  completedAt: optionalDate,
};

export const milestoneCreateSchema = z.object({
  ...milestoneFields,
  projectId: z.string().min(1),
  phase: milestoneFields.phase.default("EXPLORE"),
  dueDate: requiredDate,
});

export const milestoneUpdateSchema = nonEmptyPatch(z.object(milestoneFields).partial());

// ═══════════════════════════════════════════════════════════════════════════
//  UZYTKOWNICY / ADMIN
// ═══════════════════════════════════════════════════════════════════════════

const userFields = {
  fullName: z.string().trim().min(3).max(160),
  role: z.enum(ROLES),
  position: optionalText,
  fte: z.number().min(0).max(2),
  hourlyRate: optionalMoney,
};

export const userCreateSchema = z.object({
  ...userFields,
  email: z.string().email(),
  password: z.string().min(10, "Haslo ma minimum 10 znakow").max(128),
  role: userFields.role.default("CONSULTANT"),
  fte: userFields.fte.default(1),
});

export const userUpdateSchema = nonEmptyPatch(
  z
    .object({
      ...userFields,
      isActive: z.boolean(),
      password: z.union([z.string().min(10).max(128), z.null()]).optional(),
    })
    .partial(),
);

// ═══════════════════════════════════════════════════════════════════════════
//  PANEL USPRAWNIEN
// ═══════════════════════════════════════════════════════════════════════════

export const improvementCreateSchema = z.object({
  title: z.string().trim().min(5, "Tytul zgloszenia ma minimum 5 znakow").max(200),
  body: z.string().trim().min(10, "Opisz pomysl w minimum 10 znakach").max(4000),
});

export const improvementUpdateSchema = nonEmptyPatch(
  z.object({ status: z.enum(IMPROVEMENT_STATUSES), adminNote: optionalText }).partial(),
);

/**
 * Personalizacja. `defaultView` jest sciezka, na ktora przekierowuje korzen
 * serwisu — musi byc z zamknietej listy, inaczej dowolny string staje sie
 * otwartym przekierowaniem na obca domene.
 */
export const ALLOWED_DEFAULT_VIEWS = [
  "/dashboard",
  "/projects",
  "/tasks",
  "/gantt",
  "/notifications",
  "/crm",
  "/kpi",
  "/finances",
  "/experts",
  "/improvements",
] as const;

export const preferencesSchema = nonEmptyPatch(
  z
    .object({
      theme: z.enum(["light", "dark", "system"]),
      defaultView: z.enum(ALLOWED_DEFAULT_VIEWS),
      urgentDays: z.number().int().min(1).max(30),
    })
    .partial(),
);

// ═══════════════════════════════════════════════════════════════════════════
//  KOMENTARZE
// ═══════════════════════════════════════════════════════════════════════════

/** Komentarz i notatka naleza do zadania albo do projektu — dokladnie jednego. */
const target = {
  taskId: z.string().min(1).optional(),
  projectId: z.string().min(1).optional(),
};
const oneTarget = (d: { taskId?: string; projectId?: string }) => !!d.taskId !== !!d.projectId;
const oneTargetError = { message: "Wpis należy do zadania albo do projektu", path: ["taskId"] };

export const commentCreateSchema = z
  .object({
    ...target,
    body: z.string().trim().min(1, "Komentarz jest pusty").max(4000),
    mentions: z.array(z.string()).max(50).default([]),
  })
  .refine(oneTarget, oneTargetError);

// ═══════════════════════════════════════════════════════════════════════════
//  NOTATKI (zadania i projekty)
// ═══════════════════════════════════════════════════════════════════════════

const noteFields = {
  /** Tytul opcjonalny — pusty napis zapisuje sie jako null. */
  title: z
    .union([z.string().trim().max(160, "Tytuł notatki ma najwyżej 160 znaków"), z.null()])
    .optional()
    .transform((v) => (v === undefined ? undefined : v === null || v === "" ? null : v)),
  body: z
    .string()
    .trim()
    .min(1, "Notatka jest pusta")
    .max(20000, "Notatka ma najwyżej 20 000 znaków"),
  isPinned: z.boolean(),
};

export const noteCreateSchema = z
  .object({ ...target, ...noteFields, isPinned: noteFields.isPinned.default(false) })
  .refine(oneTarget, oneTargetError);

export const noteUpdateSchema = nonEmptyPatch(z.object(noteFields).partial());

// ═══════════════════════════════════════════════════════════════════════════
//  EKSPERCI ZEWNETRZNI
// ═══════════════════════════════════════════════════════════════════════════

const expertFields = {
  fullName: z.string().trim().min(3).max(160),
  specialty: z.string().trim().min(2).max(160),
  company: optionalText,
  email: z
    .union([z.string().email("Nieprawidlowy e-mail"), z.literal(""), z.null()])
    .optional()
    .transform((v) => (v === undefined ? undefined : v === null || v === "" ? null : v)),
  phone: optionalText,
  hourlyRate: optionalMoney,
  availability: z.enum(["DOSTEPNY", "OGRANICZONA", "NIEDOSTEPNY"]),
  rating: z.union([z.number().int().min(1).max(5), z.null()]).optional(),
  notes: optionalText,
};

export const expertCreateSchema = z.object({
  ...expertFields,
  availability: expertFields.availability.default("DOSTEPNY"),
});

export const expertUpdateSchema = nonEmptyPatch(
  z.object({ ...expertFields, isActive: z.boolean() }).partial(),
);

export const expertAssignmentSchema = z.object({
  projectId: z.string().min(1),
  expertId: z.string().min(1),
  scope: z.string().trim().min(3, "Opisz zakres prac").max(500),
  contractValue: optionalMoney,
  startDate: optionalDate,
  endDate: optionalDate,
});

// ═══════════════════════════════════════════════════════════════════════════
//  NOTATKI ZE SPOTKAN
// ═══════════════════════════════════════════════════════════════════════════

export const meetingNoteCreateSchema = z
  .object({
    title: z.string().trim().min(3, "Tytul notatki ma minimum 3 znaki").max(200),
    meetingDate: requiredDate,
    projectId: optionalRef,
    clientId: optionalRef,
    content: optionalText,
    attendees: optionalText,
    items: z.array(z.string().trim().min(1).max(500)).max(100).default([]),
  })
  .refine((v) => !!v.projectId || !!v.clientId, {
    message: "Notatka musi dotyczyc projektu albo klienta",
    path: ["projectId"],
  });

export const meetingNoteUpdateSchema = nonEmptyPatch(
  z
    .object({
      title: z.string().trim().min(3).max(200),
      meetingDate: optionalDate,
      content: optionalText,
      attendees: optionalText,
    })
    .partial(),
);

/** Konwersja punktu notatki na zadanie — reszta pol dziedziczy sie z notatki. */
export const noteItemConvertSchema = z.object({
  assigneeId: optionalRef,
  dueDate: optionalDate,
  priority: z.enum(PRIORITIES).default("MEDIUM"),
  projectId: optionalRef,
});

// ═══════════════════════════════════════════════════════════════════════════
//  RAPORTY STATUSOWE
// ═══════════════════════════════════════════════════════════════════════════

export const statusReportCreateSchema = z.object({
  projectId: z.string().min(1),
  reportDate: requiredDate,
  ragStatus: z.enum(RAG_STATUSES),
  summary: z.string().trim().min(10, "Podsumowanie ma minimum 10 znakow").max(4000),
  budgetNote: optionalText,
});

// ═══════════════════════════════════════════════════════════════════════════
//  ZESPOL PROJEKTOWY
// ═══════════════════════════════════════════════════════════════════════════

const memberFields = {
  role: z.enum(PROJECT_MEMBER_ROLES),
  /// Udzial w projekcie jako ulamek etatu; 1 = pelny czas jednej osoby.
  allocation: z.union([z.number().min(0).max(2), z.null()]).optional(),
  leftAt: optionalDate,
};

export const projectMemberCreateSchema = z.object({
  ...memberFields,
  projectId: z.string().min(1),
  userId: z.string().min(1),
  role: memberFields.role.default("KONSULTANT"),
});

export const projectMemberUpdateSchema = nonEmptyPatch(z.object(memberFields).partial());

// ═══════════════════════════════════════════════════════════════════════════
//  CELE I KPI
// ═══════════════════════════════════════════════════════════════════════════

/** Liczba z formularza — przyjmuje tez string z przecinkiem ("12,5"). */
const requiredNumber = z
  .union([z.number(), z.string().trim().min(1)])
  .transform((v) => (typeof v === "number" ? v : Number(v.replace(/\s/g, "").replace(",", "."))))
  .refine((v) => Number.isFinite(v), { message: "Nieprawidlowa liczba" });

/** Liczba opcjonalna i czyszczalna — pominieta zostaje pominieta (zasada pliku). */
const optionalNumber = z
  .union([z.number(), z.string(), z.null()])
  .optional()
  .transform((v) => {
    if (v === undefined) return undefined;
    if (v === null || v === "") return null;
    const n = typeof v === "number" ? v : Number(String(v).replace(/\s/g, "").replace(",", "."));
    return Number.isFinite(n) ? n : null;
  });

const filterFields = {
  filterSource: z.union([z.enum(LEAD_SOURCES), z.null()]).optional(),
  filterServiceType: z.union([z.enum(SERVICE_TYPES), z.null()]).optional(),
  filterOwnerId: optionalRef,
};

const kpiFields = {
  name: z.string().trim().min(2, "Nazwa wskaźnika ma minimum 2 znaki").max(120),
  description: optionalText,
  metric: z.enum([...METRIC_KEYS, MANUAL_METRIC]),
  category: z.enum(KPI_CATEGORIES),
  period: z.enum(KPI_PERIODS),
  target: optionalNumber,
  direction: z.enum(KPI_DIRECTIONS),
  warnThreshold: z.number().int().min(1).max(99),
  ...filterFields,
  unit: z.union([z.enum(MANUAL_KPI_UNITS), z.null()]).optional(),
  aggregation: z.union([z.enum(KPI_AGGREGATIONS), z.null()]).optional(),
  position: z.number().int().min(0).max(100_000),
  isVisible: z.boolean(),
};

/**
 * Tworzenie wskaznika. Kategoria i kierunek sa opcjonalne — dla wskaznika
 * z katalogu wynikaja z katalogu (trasa je uzupelnia), reczny wybiera je sam.
 */
export const kpiCreateSchema = z
  .object({
    ...kpiFields,
    category: kpiFields.category.optional(),
    direction: kpiFields.direction.optional(),
    period: kpiFields.period.default("MONTH"),
    warnThreshold: kpiFields.warnThreshold.default(80),
    position: kpiFields.position.optional(),
    isVisible: kpiFields.isVisible.default(true),
  })
  .refine((v) => v.metric !== MANUAL_METRIC || (!!v.unit && !!v.aggregation), {
    message: "Wskaźnik ręczny wymaga jednostki i sposobu sumowania wpisów",
    path: ["unit"],
  });

export const kpiUpdateSchema = nonEmptyPatch(z.object(kpiFields).partial());

export const kpiReorderSchema = z.object({
  ids: z.array(z.string().min(1)).min(1).max(500),
});

export const kpiEntryCreateSchema = z.object({
  date: requiredDate,
  value: requiredNumber,
  note: optionalText,
});

const objectiveFields = {
  title: z.string().trim().min(3, "Cel ma minimum 3 znaki").max(200),
  description: optionalText,
  periodStart: optionalRequiredDate,
  periodEnd: optionalRequiredDate,
  ownerId: optionalRef,
  status: z.enum(OBJECTIVE_STATUSES),
  position: z.number().int().min(0).max(100_000),
};

export const objectiveCreateSchema = z
  .object({
    ...objectiveFields,
    periodStart: requiredDate,
    periodEnd: requiredDate,
    status: objectiveFields.status.default("ACTIVE"),
    position: objectiveFields.position.optional(),
  })
  .refine((v) => v.periodEnd >= v.periodStart, {
    message: "Koniec okresu nie może być przed jego początkiem",
    path: ["periodEnd"],
  });

export const objectiveUpdateSchema = nonEmptyPatch(z.object(objectiveFields).partial());

const keyResultFields = {
  title: z.string().trim().min(3, "Rezultat ma minimum 3 znaki").max(200),
  kind: z.enum(KEY_RESULT_KINDS),
  metric: z.union([z.enum(METRIC_KEYS), z.null()]).optional(),
  ...filterFields,
  unit: z.enum(MANUAL_KPI_UNITS),
  startValue: requiredNumber,
  targetValue: requiredNumber,
  weight: z.number().min(0.1).max(10),
  position: z.number().int().min(0).max(100_000),
};

export const keyResultCreateSchema = z
  .object({
    ...keyResultFields,
    kind: keyResultFields.kind.default("MANUAL"),
    unit: keyResultFields.unit.default("COUNT"),
    startValue: keyResultFields.startValue.default(0),
    weight: keyResultFields.weight.default(1),
    position: keyResultFields.position.optional(),
  })
  .refine((v) => v.kind !== "METRIC" || !!v.metric, {
    message: "Wybierz wskaźnik, z którego liczy się rezultat",
    path: ["metric"],
  })
  .refine((v) => v.targetValue !== v.startValue, {
    message: "Wartość docelowa musi różnić się od startowej",
    path: ["targetValue"],
  });

export const keyResultUpdateSchema = nonEmptyPatch(z.object(keyResultFields).partial());

export const checkInCreateSchema = z.object({
  value: optionalNumber,
  confidence: z.enum(CHECKIN_CONFIDENCE),
  note: optionalText,
});
