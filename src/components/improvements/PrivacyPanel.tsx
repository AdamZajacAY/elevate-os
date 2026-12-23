"use client";

import { useState } from "react";
import Link from "next/link";
import { Card, CardHeader } from "@/components/ui/Card";
import { readError } from "@/components/crm/Dialog";
import { LEGAL, LEGAL_SHORT } from "@/lib/legal";

/**
 * Prawa osoby, ktora korzysta z platformy (RODO art. 15–21), dostepne bez pytania
 * Administratora: kopia wlasnych danych i wylogowanie wszystkich sesji. Reszte praw
 * (sprostowanie, usuniecie, sprzeciw) realizuje Administrator — tu jest do niego kontakt.
 */
export function PrivacyPanel() {
  const [confirming, setConfirming] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function revokeAll() {
    setPending(true);
    setError(null);
    const res = await fetch("/api/sessions", { method: "DELETE" });
    if (!res.ok) {
      setError(await readError(res, "Nie udało się wylogować sesji."));
      setPending(false);
      return;
    }
    // Biezaca sesja tez jest juz niewazna — trasa wylogowania kasuje ciasteczko.
    window.location.href = "/login/wyloguj";
  }

  const button =
    "rounded-lg border border-border bg-bg px-3.5 py-1.5 text-[12.5px] font-semibold text-ink hover:border-accent hover:text-accent disabled:opacity-50";

  return (
    <Card>
      <CardHeader title="Twoje dane i prywatność" subtitle="Prawa z RODO, które realizujesz sam" />
      <div className="space-y-4 p-5 text-[13px] text-ink-soft">
        <div>
          <a href="/api/gdpr/export" download className={`inline-block ${button}`}>
            Pobierz moje dane (JSON)
          </a>
          <p className="mt-1.5 text-[12px] text-muted">
            Konto, zadania, czas pracy, komentarze, powiadomienia i historia Twoich działań — w
            formacie do odczytu maszynowego (art. 15 i 20 RODO).
          </p>
        </div>

        <div>
          {confirming ? (
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[12.5px] text-ink">Wylogować wszędzie, także tutaj?</span>
              <button onClick={revokeAll} disabled={pending} className={button}>
                {pending ? "Wylogowuję…" : "Tak, wyloguj"}
              </button>
              <button
                onClick={() => setConfirming(false)}
                disabled={pending}
                className="px-2 py-1.5 text-[12.5px] text-muted hover:text-ink"
              >
                Anuluj
              </button>
            </div>
          ) : (
            <button onClick={() => setConfirming(true)} className={button}>
              Wyloguj na wszystkich urządzeniach
            </button>
          )}
          <p className="mt-1.5 text-[12px] text-muted">
            Po zalogowaniu na cudzym komputerze albo przy podejrzeniu, że ktoś ma dostęp do Twojej
            sesji. Zmiana hasła wylogowuje wszystkie urządzenia sama.
          </p>
          {error && <p className="mt-1.5 text-[12px] text-crit">{error}</p>}
        </div>

        <p className="border-t border-border pt-3 text-[12px] leading-relaxed text-muted">
          Administrator danych: {LEGAL_SHORT}.{" "}
          Sprostowanie, usunięcie danych, ograniczenie przetwarzania albo sprzeciw — napisz na{" "}
          <a href={`mailto:${LEGAL.privacyEmail}`} className="text-accent hover:underline">
            {LEGAL.privacyEmail}
          </a>
          . Zasady przetwarzania opisuje{" "}
          <Link href="/polityka-prywatnosci" className="text-accent hover:underline">
            polityka prywatności
          </Link>
          .
        </p>
      </div>
    </Card>
  );
}
