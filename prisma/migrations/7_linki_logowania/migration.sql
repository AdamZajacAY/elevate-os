-- Jednorazowe linki z maila: logowanie bez hasla (magic link) i ustawienie nowego hasla
-- wyslane przez administratora. W bazie tylko skrot tokenu, nigdy sam token.

-- CreateTable
CREATE TABLE "tokeny_logowania" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "purpose" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "usedAt" TIMESTAMP(3),
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "tokeny_logowania_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "tokeny_logowania_tokenHash_key" ON "tokeny_logowania"("tokenHash");

-- CreateIndex
CREATE INDEX "tokeny_logowania_userId_purpose_createdAt_idx" ON "tokeny_logowania"("userId", "purpose", "createdAt");

-- AddForeignKey
ALTER TABLE "tokeny_logowania" ADD CONSTRAINT "tokeny_logowania_userId_fkey" FOREIGN KEY ("userId") REFERENCES "uzytkownicy"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Reguly, ktorych Prisma nie wyraza w schemacie:
--  - cel tylko z listy,
--  - link wygasa po utworzeniu, nie przed.
ALTER TABLE "tokeny_logowania" ADD CONSTRAINT "tokeny_logowania_cel_check"
  CHECK ("purpose" IN ('MAGIC_LINK', 'PASSWORD_RESET'));

ALTER TABLE "tokeny_logowania" ADD CONSTRAINT "tokeny_logowania_waznosc_check"
  CHECK ("expiresAt" > "createdAt");
