-- Unieważnianie sesji po zmianie hasła i "Wyloguj na wszystkich urządzeniach":
-- sesje (JWT) wystawione przed tą chwilą przestają działać.
ALTER TABLE "uzytkownicy" ADD COLUMN "sessionsValidAfter" TIMESTAMP(3);

-- Anonimizacja eksperta zewnętrznego (RODO art. 17) — osoba fizyczna, jak kontakt klienta.
ALTER TABLE "eksperci_zewnetrzni" ADD COLUMN "anonymizedAt" TIMESTAMP(3);
