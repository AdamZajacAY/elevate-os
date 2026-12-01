-- Spotkania i calle jako rodzaje zadania, zakres "od-do" z opcjonalnymi godzinami,
-- miejsce / link i osoba kontaktowa klienta.

-- AlterTable
ALTER TABLE "zadania" ADD COLUMN     "contactId" TEXT,
ADD COLUMN     "hasTime" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "kind" TEXT NOT NULL DEFAULT 'TASK',
ADD COLUMN     "location" TEXT,
ADD COLUMN     "startAt" TIMESTAMP(3);

-- CreateIndex
CREATE INDEX "zadania_contactId_idx" ON "zadania"("contactId");

-- AddForeignKey
ALTER TABLE "zadania" ADD CONSTRAINT "zadania_contactId_fkey" FOREIGN KEY ("contactId") REFERENCES "kontakty_klienta"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Reguly, ktorych Prisma nie wyraza w schemacie (API sprawdza je wczesniej i zwraca 422):
--  - rodzaj tylko z listy,
--  - poczatek nie pozniej niz koniec,
--  - spotkanie i call zawsze maja date,
--  - osoba kontaktowa tylko przy zadaniu klienta (CRM).
ALTER TABLE "zadania" ADD CONSTRAINT "zadania_rodzaj_check"
  CHECK ("kind" IN ('TASK', 'MEETING', 'CALL'));

ALTER TABLE "zadania" ADD CONSTRAINT "zadania_od_do_check"
  CHECK ("startAt" IS NULL OR "dueDate" IS NULL OR "startAt" <= "dueDate");

ALTER TABLE "zadania" ADD CONSTRAINT "zadania_spotkanie_data_check"
  CHECK ("kind" = 'TASK' OR "dueDate" IS NOT NULL);

ALTER TABLE "zadania" ADD CONSTRAINT "zadania_kontakt_check"
  CHECK ("contactId" IS NULL OR "clientId" IS NOT NULL);
