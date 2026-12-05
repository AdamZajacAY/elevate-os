"use client";

import { useState } from "react";
import { Card, CardHeader } from "@/components/ui/Card";
import { EmptyState } from "@/components/ui/EmptyState";
import { readError } from "@/components/crm/Dialog";
import { formatDate, formatTime } from "@/lib/format";

type Backup = { name: string; sizeBytes: number; createdAt: string };

/** Kopia dzienna z bazy — ten sam ksztalt co `DailyBackupInfo` po stronie serwera. */
export type DailyBackup = {
  id: string;
  day: string;
  fileName: string;
  sizeBytes: number;
  compressedBytes: number;
  createdAt: string;
};

function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} kB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

const rowClass = "flex items-center gap-3 px-2.5 py-1.5 hover:bg-surface-2";

/**
 * Kopie zapasowe (spec 10): dzienne robia sie same i leza w bazie przez 14 dni,
 * reczna pobiera Administrator. Lista "na dysku" tylko tam, gdzie serwer ma trwaly dysk.
 */
export function BackupsPanel({ initial, initialDaily }: { initial: Backup[]; initialDaily: DailyBackup[] }) {
  const [backups, setBackups] = useState(initial);
  const [daily, setDaily] = useState(initialDaily);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function createBackup() {
    setPending(true);
    setError(null);
    setMessage(null);

    const res = await fetch("/api/admin/backups", { method: "POST" });
    if (!res.ok) {
      setError(await readError(res, "Nie udało się utworzyć kopii."));
      setPending(false);
      return;
    }

    // Kopia wraca jako plik — na Renderze dysk jest efemeryczny, więc trwała
    // kopia poza bazą to ta pobrana na dysk użytkownika.
    const blob = await res.blob();
    const name =
      res.headers.get("content-disposition")?.match(/filename="(.+?)"/)?.[1] ??
      "elevate-kopia.json";
    const persisted = res.headers.get("x-backup-persisted") === "true";

    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = name;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    setTimeout(() => URL.revokeObjectURL(url), 10_000);

    setMessage(
      `Kopia pobrana: ${name} (${formatSize(blob.size)})` +
        (persisted ? " — zapisana także na serwerze." : "."),
    );

    const list = await fetch("/api/admin/backups");
    if (list.ok) {
      const body = (await list.json()) as { backups: Backup[]; daily: DailyBackup[] };
      setBackups(body.backups);
      setDaily(body.daily);
    }
    setPending(false);
  }

  return (
    <Card>
      <CardHeader
        title="Kopie zapasowe"
        subtitle="Automatycznie raz dziennie — trzymamy 14 ostatnich dni"
        action={
          <button
            onClick={createBackup}
            disabled={pending}
            className="rounded-lg bg-accent-deep px-3.5 py-1.5 text-[12.5px] font-bold text-on-accent hover:opacity-90 disabled:opacity-50"
          >
            {pending ? "Tworzenie…" : "Pobierz kopię teraz"}
          </button>
        }
      />
      <div className="p-3">
        {error && (
          <p className="mb-2 rounded-lg border border-crit bg-crit-soft px-3 py-2 text-[12.5px] text-crit">
            {error}
          </p>
        )}
        {message && (
          <p className="mb-2 rounded-lg border border-good bg-good-soft px-3 py-2 text-[12.5px] text-good">
            {message}
          </p>
        )}

        {daily.length === 0 ? (
          <EmptyState
            title="Jeszcze nie ma kopii dziennej"
            hint="Powstaje sama przy pierwszym wejściu w aplikację danego dnia — odśwież stronę za chwilę."
          />
        ) : (
          <ul className="space-y-0.5" aria-label="Kopie dzienne">
            {daily.map((b) => (
              <li key={b.id} className={rowClass}>
                <span className="w-[96px] shrink-0 font-mono text-[12px] font-semibold text-ink">
                  {formatDate(b.day)}
                </span>
                <span className="min-w-0 flex-1 truncate font-mono text-[11px] text-muted">
                  o {formatTime(b.createdAt)} · {formatSize(b.sizeBytes)}
                </span>
                <a
                  href={`/api/admin/backups/${b.id}`}
                  download={b.fileName}
                  className="shrink-0 text-[12px] font-semibold text-accent hover:underline"
                >
                  Pobierz
                </a>
              </li>
            ))}
          </ul>
        )}

        {backups.length > 0 && (
          <>
            <p className="mt-4 px-2.5 text-[11px] font-bold uppercase tracking-wide text-muted">
              Na dysku serwera
            </p>
            <ul className="mt-1 space-y-0.5">
              {backups.map((b) => (
                <li key={b.name} className={rowClass}>
                  <span className="min-w-0 flex-1 truncate font-mono text-[11.5px] text-ink-soft">
                    {b.name}
                  </span>
                  <span className="shrink-0 font-mono text-[11px] text-muted">
                    {formatSize(b.sizeBytes)}
                  </span>
                  <span className="w-[96px] shrink-0 text-right font-mono text-[11px] text-muted">
                    {formatDate(b.createdAt)}
                  </span>
                </li>
              ))}
            </ul>
          </>
        )}

        <p className="mt-3 px-2.5 text-[12px] leading-relaxed text-muted">
          Kopia dzienna powstaje sama przy pierwszym ruchu w aplikacji danego dnia (wejście,
          odświeżenie kalendarza, skan powiadomień) i leży w bazie 14 dni. Każda to zrzut
          wszystkich tabel w JSON. Chroni przed pomyłką w danych, nie przed utratą całej bazy,
          dlatego co jakiś czas pobierz kopię na swój dysk.
        </p>
        <p className="mt-1.5 px-2.5 text-[12px] leading-relaxed text-muted">
          RODO: dane osoby zanonimizowanej znikają z kopii najpóźniej po 14 dniach. Po odtworzeniu
          bazy z kopii trzeba ponowić anonimizacje z rejestru żądań.
        </p>
      </div>
    </Card>
  );
}
