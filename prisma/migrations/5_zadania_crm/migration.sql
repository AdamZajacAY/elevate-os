-- Zadania w CRM: zadanie moze nalezec do klienta (i opcjonalnie szansy) zamiast do projektu,
-- ma autora i wspolpracownikow; klient dostaje opiekuna.
-- Jedyna zmiana istniejacej kolumny: "zadania"."projectId" przestaje byc wymagane.
-- Istniejace zadania maja projekt, wiec spelniaja nowe ograniczenie CHECK bez przepisywania.
-- AlterTable
ALTER TABLE "klienci" ADD COLUMN     "ownerId" TEXT;

-- AlterTable
ALTER TABLE "zadania" ADD COLUMN     "clientId" TEXT,
ADD COLUMN     "createdById" TEXT,
ADD COLUMN     "opportunityId" TEXT,
ALTER COLUMN "projectId" DROP NOT NULL;

-- CreateTable
CREATE TABLE "wspolpracownicy_zadan" (
    "taskId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "wspolpracownicy_zadan_pkey" PRIMARY KEY ("taskId","userId")
);

-- CreateIndex
CREATE INDEX "wspolpracownicy_zadan_userId_idx" ON "wspolpracownicy_zadan"("userId");

-- CreateIndex
CREATE INDEX "klienci_ownerId_idx" ON "klienci"("ownerId");

-- CreateIndex
CREATE INDEX "zadania_clientId_status_idx" ON "zadania"("clientId", "status");

-- CreateIndex
CREATE INDEX "zadania_opportunityId_idx" ON "zadania"("opportunityId");

-- AddForeignKey
ALTER TABLE "klienci" ADD CONSTRAINT "klienci_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "uzytkownicy"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "zadania" ADD CONSTRAINT "zadania_clientId_fkey" FOREIGN KEY ("clientId") REFERENCES "klienci"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "zadania" ADD CONSTRAINT "zadania_opportunityId_fkey" FOREIGN KEY ("opportunityId") REFERENCES "pipeline_szans"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "zadania" ADD CONSTRAINT "zadania_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "uzytkownicy"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "wspolpracownicy_zadan" ADD CONSTRAINT "wspolpracownicy_zadan_taskId_fkey" FOREIGN KEY ("taskId") REFERENCES "zadania"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "wspolpracownicy_zadan" ADD CONSTRAINT "wspolpracownicy_zadan_userId_fkey" FOREIGN KEY ("userId") REFERENCES "uzytkownicy"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Dokladnie jeden kontekst: projekt ALBO klient. Szansa tylko razem z klientem.
-- Prisma nie wyraza CHECK w schemacie — ograniczenie zyje wylacznie tutaj.
ALTER TABLE "zadania" ADD CONSTRAINT "zadania_kontekst_check"
  CHECK ((("projectId" IS NOT NULL) <> ("clientId" IS NOT NULL)) AND ("opportunityId" IS NULL OR "clientId" IS NOT NULL));
