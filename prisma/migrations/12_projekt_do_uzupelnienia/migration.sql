-- Projekt zalozony automatycznie z wygranej szansy czeka na uzupelnienie danych.
ALTER TABLE "projekty" ADD COLUMN "needsSetup" BOOLEAN NOT NULL DEFAULT false;
