-- Automatyczna kopia dzienna trzymana w bazie (plan darmowy Rendera nie ma trwalego dysku).
-- Jedna na dzien — unikalny dzien chroni przed dwiema kopiami przy rownoleglych wyzwoleniach.

-- CreateTable
CREATE TABLE "kopie_dzienne" (
    "id" TEXT NOT NULL,
    "day" DATE NOT NULL,
    "fileName" TEXT NOT NULL,
    "content" BYTEA NOT NULL,
    "sizeBytes" INTEGER NOT NULL,
    "compressedBytes" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "kopie_dzienne_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "kopie_dzienne_day_key" ON "kopie_dzienne"("day");
