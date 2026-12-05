import "dotenv/config";
import { ensureDailyBackup } from "../src/server/services/backup";

/**
 * Kopia dzienna na zadanie (`npm run backup`) — ta sama, ktora aplikacja robi sama
 * przy pierwszym ruchu danego dnia; pomijana, gdy dzisiejsza juz jest.
 *
 * Uruchamiana jako osobny proces przed startem serwera, a nie przez
 * `instrumentation.ts` Next.js — ten kompiluje się także dla środowiska edge,
 * które nie ma `node:fs` ani sterownika SQLite, co wywracało cały serwer.
 * Osobny proces nie dotyka bundlera i działa tak samo w dev i w produkcji.
 */
async function main() {
  try {
    const backup = await ensureDailyBackup({ force: true });
    if (backup) {
      console.info(
        `[backup] kopia dzienna: ${backup.fileName} (${Math.round(backup.sizeBytes / 1024)} kB, ` +
          `po kompresji ${Math.round(backup.compressedBytes / 1024)} kB)`,
      );
    } else {
      console.info("[backup] dzisiejsza kopia już istnieje — pomijam");
    }
  } catch (err) {
    // Nieudana kopia nie może zablokować startu aplikacji.
    console.error("[backup] kopia dzienna nieudana:", err instanceof Error ? err.message : err);
  }
  process.exit(0);
}

main();
