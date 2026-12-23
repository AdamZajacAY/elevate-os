-- Weryfikacja dwuetapowa (TOTP): zaszyfrowany sekret, data wlaczenia,
-- ostatni zuzyty krok (ochrona przed powtorzeniem kodu) i skroty kodow zapasowych.
ALTER TABLE "uzytkownicy" ADD COLUMN     "totpEnabledAt" TIMESTAMP(3),
ADD COLUMN     "totpLastStep" INTEGER,
ADD COLUMN     "totpRecoveryCodes" TEXT,
ADD COLUMN     "totpSecret" TEXT;
