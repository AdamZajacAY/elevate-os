-- Zadania, spotkania i calle powtarzajace sie wg reguly (seria). Kazde wystapienie
-- to zwykle zadanie z "seriesId"; seria trzyma regule i stan generatora.

-- AlterTable
ALTER TABLE "zadania" ADD COLUMN     "seriesException" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "seriesId" TEXT;

-- CreateTable
CREATE TABLE "serie_zadan" (
    "id" TEXT NOT NULL,
    "frequency" TEXT NOT NULL,
    "interval" INTEGER NOT NULL DEFAULT 1,
    "weekdays" TEXT,
    "anchorDate" DATE NOT NULL,
    "until" DATE,
    "count" INTEGER,
    "generatedThrough" DATE NOT NULL,
    "endedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "serie_zadan_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "serie_zadan_endedAt_idx" ON "serie_zadan"("endedAt");

-- CreateIndex
CREATE INDEX "zadania_seriesId_dueDate_idx" ON "zadania"("seriesId", "dueDate");

-- AddForeignKey
ALTER TABLE "zadania" ADD CONSTRAINT "zadania_seriesId_fkey" FOREIGN KEY ("seriesId") REFERENCES "serie_zadan"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Reguly, ktorych Prisma nie wyraza w schemacie (API sprawdza je wczesniej i zwraca 422):
--  - czestotliwosc tylko z listy, odstep 1-52,
--  - koniec serii albo data, albo liczba wystapien (nie oba), liczba co najmniej 2,
--  - koniec serii nie wczesniej niz pierwsze wystapienie,
--  - wystapienie serii zawsze ma termin — od niego liczy sie regula.
ALTER TABLE "serie_zadan" ADD CONSTRAINT "serie_zadan_czestotliwosc_check"
  CHECK ("frequency" IN ('DAILY', 'WEEKLY', 'MONTHLY'));

ALTER TABLE "serie_zadan" ADD CONSTRAINT "serie_zadan_odstep_check"
  CHECK ("interval" BETWEEN 1 AND 52);

ALTER TABLE "serie_zadan" ADD CONSTRAINT "serie_zadan_koniec_check"
  CHECK (("until" IS NULL OR "count" IS NULL) AND ("count" IS NULL OR "count" >= 2));

ALTER TABLE "serie_zadan" ADD CONSTRAINT "serie_zadan_do_check"
  CHECK ("until" IS NULL OR "until" >= "anchorDate");

ALTER TABLE "zadania" ADD CONSTRAINT "zadania_seria_termin_check"
  CHECK ("seriesId" IS NULL OR "dueDate" IS NOT NULL);
