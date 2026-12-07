-- Formalności z klientem: status umowy i NDA (TAK | NIE | W_TRAKCIE).
-- Null = nieustalone — dotychczasowi klienci nie dostają z automatu "Nie".
ALTER TABLE "klienci" ADD COLUMN "contractStatus" TEXT;
ALTER TABLE "klienci" ADD COLUMN "ndaStatus" TEXT;
