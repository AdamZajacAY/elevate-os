"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { readError } from "@/components/crm/Dialog";

export type SetupFact = { label: string; value: string };

/**
 * Baner projektu "do uzupełnienia" — zalozonego automatycznie przy zamknieciu
 * szansy na Zakup. Zbiera w jednym miejscu to, co wiadomo z pipeline'u i karty
 * klienta (czytane na zywo, nie kopiowane — kontakty i statusy umow maja jedno
 * zrodlo prawdy przy kliencie), oraz liste pol, ktorych sprzedaz nie zna.
 *
 * Flage gasi opiekun swiadomie. Samo wypelnienie pol jej nie gasi: czesc
 * projektow naprawde nie ma np. daty konca, a "zespol" to nie pole formularza.
 */
export function ProjectSetupBanner({
  projectId,
  canEdit,
  createdAt,
  source,
  inherited,
  facts,
  gaps,
}: {
  projectId: string;
  canEdit: boolean;
  createdAt: string;
  source: { title: string; href: string | null } | null;
  inherited: string[];
  facts: SetupFact[];
  gaps: string[];
}) {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function markDone() {
    if (
      gaps.length > 0 &&
      !window.confirm(`Wciąż puste: ${gaps.join(", ")}. Oznaczyć projekt jako uzupełniony?`)
    ) {
      return;
    }
    setPending(true);
    setError(null);
    const res = await fetch(`/api/projects/${projectId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ needsSetup: false }),
    });
    if (!res.ok) {
      setError(await readError(res, "Nie udało się zapisać."));
      setPending(false);
      return;
    }
    router.refresh();
  }

  return (
    <section
      aria-label="Projekt do uzupełnienia"
      className="border border-warn bg-warn-soft px-5 py-4"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <p className="font-display text-[15px] font-bold text-warn">Projekt do uzupełnienia</p>
          <p className="mt-1 text-[13px] text-ink-soft">
            Założony automatycznie {createdAt} po zamknięciu szansy na Zakup
            {source ? (
              <>
                {" "}
                —{" "}
                {source.href ? (
                  <Link href={source.href} className="font-semibold text-accent hover:underline">
                    „{source.title}”
                  </Link>
                ) : (
                  <span className="font-semibold text-ink">„{source.title}”</span>
                )}
              </>
            ) : null}
            . Z CRM przeszły: {inherited.join(", ")}.
          </p>
        </div>
        {canEdit && (
          <button
            onClick={markDone}
            disabled={pending}
            className="shrink-0 bg-accent-deep px-4 py-2 text-[13px] font-bold text-on-accent hover:opacity-90 disabled:opacity-50"
          >
            {pending ? "Zapisywanie…" : "Uzupełnione"}
          </button>
        )}
      </div>

      <div className="mt-3 grid gap-4 md:grid-cols-2">
        <div>
          <p className="section-label">Do uzupełnienia</p>
          {gaps.length > 0 ? (
            <ul className="mt-1.5 flex flex-wrap gap-1.5">
              {gaps.map((g) => (
                <li
                  key={g}
                  className="border border-warn bg-surface px-2.5 py-0.5 text-[12px] font-semibold text-warn"
                >
                  {g}
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-1.5 text-[12.5px] text-ink-soft">
              Wszystkie pola wypełnione — sprawdź jeszcze model rozliczenia i potwierdź.
            </p>
          )}
          {canEdit && (
            <p className="mt-2 text-[12px] text-muted">
              Dane zmienisz przyciskiem „Edytuj” u góry, skład — w sekcji „Zespół projektowy”.
              Model rozliczenia domyślnie jednorazowy; przy abonamencie zmień go w edycji.
            </p>
          )}
        </div>

        {facts.length > 0 && (
          <div>
            <p className="section-label">Z pipeline&apos;u i karty klienta</p>
            <dl className="mt-1.5 space-y-1 text-[12.5px]">
              {facts.map((f) => (
                <div key={f.label} className="flex gap-2">
                  <dt className="shrink-0 text-muted">{f.label}:</dt>
                  <dd className="min-w-0 break-words text-ink">{f.value}</dd>
                </div>
              ))}
            </dl>
          </div>
        )}
      </div>

      {error && <p className="mt-3 text-[13px] text-crit">{error}</p>}
    </section>
  );
}
