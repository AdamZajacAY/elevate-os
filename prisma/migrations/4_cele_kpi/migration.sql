-- Cele i KPI: kanal i data pozyskania leada na szansie, wskazniki KPI z wpisami recznymi, cele OKR.
-- Migracja wylacznie dokladajaca — zadna istniejaca kolumna ani tabela nie jest zmieniana.
-- AlterTable
ALTER TABLE "pipeline_szans" ADD COLUMN     "leadDate" TIMESTAMP(3),
ADD COLUMN     "source" TEXT;

-- CreateTable
CREATE TABLE "wskazniki_kpi" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "metric" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "period" TEXT NOT NULL DEFAULT 'MONTH',
    "target" DOUBLE PRECISION,
    "direction" TEXT NOT NULL DEFAULT 'UP',
    "warnThreshold" INTEGER NOT NULL DEFAULT 80,
    "filterSource" TEXT,
    "filterServiceType" TEXT,
    "filterOwnerId" TEXT,
    "unit" TEXT,
    "aggregation" TEXT,
    "position" INTEGER NOT NULL DEFAULT 0,
    "isVisible" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "wskazniki_kpi_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "wpisy_kpi" (
    "id" TEXT NOT NULL,
    "kpiId" TEXT NOT NULL,
    "date" TIMESTAMP(3) NOT NULL,
    "value" DOUBLE PRECISION NOT NULL,
    "note" TEXT,
    "authorId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "wpisy_kpi_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "cele_okr" (
    "id" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "periodStart" TIMESTAMP(3) NOT NULL,
    "periodEnd" TIMESTAMP(3) NOT NULL,
    "ownerId" TEXT,
    "status" TEXT NOT NULL DEFAULT 'ACTIVE',
    "position" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "cele_okr_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "kluczowe_rezultaty" (
    "id" TEXT NOT NULL,
    "objectiveId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "kind" TEXT NOT NULL DEFAULT 'MANUAL',
    "metric" TEXT,
    "filterSource" TEXT,
    "filterServiceType" TEXT,
    "filterOwnerId" TEXT,
    "unit" TEXT NOT NULL DEFAULT 'COUNT',
    "startValue" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "targetValue" DOUBLE PRECISION NOT NULL,
    "currentValue" DOUBLE PRECISION,
    "weight" DOUBLE PRECISION NOT NULL DEFAULT 1,
    "position" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "kluczowe_rezultaty_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "aktualizacje_kr" (
    "id" TEXT NOT NULL,
    "keyResultId" TEXT NOT NULL,
    "value" DOUBLE PRECISION,
    "confidence" TEXT NOT NULL,
    "note" TEXT,
    "authorId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "aktualizacje_kr_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "wskazniki_kpi_category_position_idx" ON "wskazniki_kpi"("category", "position");

-- CreateIndex
CREATE INDEX "wpisy_kpi_kpiId_date_idx" ON "wpisy_kpi"("kpiId", "date");

-- CreateIndex
CREATE INDEX "cele_okr_status_periodEnd_idx" ON "cele_okr"("status", "periodEnd");

-- CreateIndex
CREATE INDEX "kluczowe_rezultaty_objectiveId_idx" ON "kluczowe_rezultaty"("objectiveId");

-- CreateIndex
CREATE INDEX "aktualizacje_kr_keyResultId_createdAt_idx" ON "aktualizacje_kr"("keyResultId", "createdAt");

-- AddForeignKey
ALTER TABLE "wpisy_kpi" ADD CONSTRAINT "wpisy_kpi_kpiId_fkey" FOREIGN KEY ("kpiId") REFERENCES "wskazniki_kpi"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "wpisy_kpi" ADD CONSTRAINT "wpisy_kpi_authorId_fkey" FOREIGN KEY ("authorId") REFERENCES "uzytkownicy"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cele_okr" ADD CONSTRAINT "cele_okr_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "uzytkownicy"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "kluczowe_rezultaty" ADD CONSTRAINT "kluczowe_rezultaty_objectiveId_fkey" FOREIGN KEY ("objectiveId") REFERENCES "cele_okr"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "aktualizacje_kr" ADD CONSTRAINT "aktualizacje_kr_keyResultId_fkey" FOREIGN KEY ("keyResultId") REFERENCES "kluczowe_rezultaty"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "aktualizacje_kr" ADD CONSTRAINT "aktualizacje_kr_authorId_fkey" FOREIGN KEY ("authorId") REFERENCES "uzytkownicy"("id") ON DELETE SET NULL ON UPDATE CASCADE;

