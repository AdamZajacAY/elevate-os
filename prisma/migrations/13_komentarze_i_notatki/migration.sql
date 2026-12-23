-- Komentarze takze do projektow (dotad tylko do zadan) i notatki zespolu przy zadaniach
-- oraz projektach. Kazdy wpis nalezy do zadania albo do projektu — dokladnie jednego.

-- AlterTable
ALTER TABLE "komentarze" ADD COLUMN     "projectId" TEXT,
ALTER COLUMN "taskId" DROP NOT NULL;

-- CreateTable
CREATE TABLE "notatki" (
    "id" TEXT NOT NULL,
    "taskId" TEXT,
    "projectId" TEXT,
    "title" TEXT,
    "body" TEXT NOT NULL,
    "isPinned" BOOLEAN NOT NULL DEFAULT false,
    "authorId" TEXT,
    "editedAt" TIMESTAMP(3),
    "editedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "notatki_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "notatki_taskId_idx" ON "notatki"("taskId");

-- CreateIndex
CREATE INDEX "notatki_projectId_idx" ON "notatki"("projectId");

-- CreateIndex
CREATE INDEX "komentarze_projectId_createdAt_idx" ON "komentarze"("projectId", "createdAt");

-- AddForeignKey
ALTER TABLE "komentarze" ADD CONSTRAINT "komentarze_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "projekty"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notatki" ADD CONSTRAINT "notatki_taskId_fkey" FOREIGN KEY ("taskId") REFERENCES "zadania"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notatki" ADD CONSTRAINT "notatki_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "projekty"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notatki" ADD CONSTRAINT "notatki_authorId_fkey" FOREIGN KEY ("authorId") REFERENCES "uzytkownicy"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notatki" ADD CONSTRAINT "notatki_editedById_fkey" FOREIGN KEY ("editedById") REFERENCES "uzytkownicy"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- Prisma nie opisuje CHECK w schemacie — pilnuje go baza: wpis bez celu albo z dwoma
-- celami (zadanie i projekt naraz) nie przejdzie, nawet z pominieciem API.
ALTER TABLE "komentarze" ADD CONSTRAINT "komentarze_zadanie_albo_projekt" CHECK (("taskId" IS NULL) <> ("projectId" IS NULL));
ALTER TABLE "notatki" ADD CONSTRAINT "notatki_zadanie_albo_projekt" CHECK (("taskId" IS NULL) <> ("projectId" IS NULL));
