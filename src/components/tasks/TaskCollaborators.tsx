"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Card, CardHeader } from "@/components/ui/Card";
import { readError } from "@/components/crm/Dialog";

/** "1 osoba", "2 osoby", "5 osób", "22 osoby". */
function peopleWord(n: number): string {
  if (n === 1) return "osoba";
  const last = n % 10;
  const lastTwo = n % 100;
  return last >= 2 && last <= 4 && (lastTwo < 12 || lastTwo > 14) ? "osoby" : "osób";
}

/**
 * Wspolpracownicy zadania. Wykonawca jest jeden i odpowiada za zadanie;
 * wspolpracownicy widza je w "Moich zadaniach", komentuja i zmieniaja status.
 * Kazdy moze sam zrezygnowac ze wspolpracy, nawet bez prawa do zarzadzania lista.
 */
export function TaskCollaborators({
  taskId,
  assigneeId,
  collaborators,
  users,
  currentUserId,
  canManage,
  meeting = false,
  recurring = false,
}: {
  /** Spotkanie / call: ci sami ludzie nazywaja sie uczestnikami. */
  meeting?: boolean;
  /** Wystapienie trwajacej serii — zmiana moze objac tez kolejne wystapienia. */
  recurring?: boolean;
  taskId: string;
  assigneeId: string | null;
  collaborators: { id: string; fullName: string }[];
  /** Aktywni uzytkownicy — kandydaci. */
  users: { id: string; fullName: string }[];
  currentUserId: string;
  canManage: boolean;
}) {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Przy serii domyslnie "tez w kolejnych" — nowa osoba na cotygodniowym callu to typowy przypadek.
  const [following, setFollowing] = useState(true);
  const scope = recurring && following ? "?scope=following" : "";

  const candidates = users.filter(
    (u) => u.id !== assigneeId && !collaborators.some((c) => c.id === u.id),
  );

  async function add(userId: string) {
    setPending(true);
    setError(null);
    const res = await fetch(`/api/tasks/${taskId}/collaborators${scope}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ userId }),
    });
    setPending(false);
    if (!res.ok) {
      setError(await readError(res, "Nie udało się dodać współpracownika."));
      return;
    }
    router.refresh();
  }

  async function remove(userId: string) {
    setPending(true);
    setError(null);
    const res = await fetch(`/api/tasks/${taskId}/collaborators/${userId}${scope}`, {
      method: "DELETE",
    });
    setPending(false);
    if (!res.ok) {
      setError(await readError(res, "Nie udało się odpiąć współpracownika."));
      return;
    }
    router.refresh();
  }

  return (
    <Card>
      <CardHeader
        title={meeting ? "Uczestnicy z zespołu" : "Współpracownicy"}
        subtitle={
          collaborators.length === 0
            ? meeting
              ? "Tylko prowadzący"
              : "Tylko wykonawca"
            : `${collaborators.length} ${peopleWord(collaborators.length)} poza ${meeting ? "prowadzącym" : "wykonawcą"}`
        }
      />
      <div className="space-y-3 px-5 py-4">
        {collaborators.length > 0 && (
          <ul className="flex flex-wrap gap-1.5">
            {collaborators.map((c) => {
              const removable = canManage || c.id === currentUserId;
              return (
                <li
                  key={c.id}
                  className="inline-flex items-center gap-1.5 bg-accent-soft py-0.5 pl-2.5 pr-1 text-[12.5px] font-semibold text-accent"
                >
                  {c.fullName}
                  {removable ? (
                    <button
                      type="button"
                      disabled={pending}
                      onClick={() => remove(c.id)}
                      title={c.id === currentUserId ? "Zrezygnuj ze współpracy" : "Odepnij"}
                      aria-label={`Odepnij współpracownika ${c.fullName}`}
                      className="px-1.5 leading-none hover:bg-accent hover:text-white disabled:opacity-40"
                    >
                      ×
                    </button>
                  ) : (
                    <span className="pr-1.5" />
                  )}
                </li>
              );
            })}
          </ul>
        )}

        {canManage ? (
          <select
            value=""
            disabled={pending || candidates.length === 0}
            onChange={(e) => e.target.value && add(e.target.value)}
            aria-label="Dodaj współpracownika"
            className="w-full rounded-lg border border-border bg-bg px-3 py-2 text-[13.5px] text-ink outline-none focus:border-accent disabled:opacity-50"
          >
            <option value="">
              {candidates.length > 0
                ? meeting
                  ? "Dodaj uczestnika…"
                  : "Dodaj współpracownika…"
                : "Wszyscy już są przy zadaniu"}
            </option>
            {candidates.map((u) => (
              <option key={u.id} value={u.id}>
                {u.fullName}
              </option>
            ))}
          </select>
        ) : (
          collaborators.length === 0 && (
            <p className="text-[12.5px] text-muted">
              Współpracowników dodaje wykonawca, autor zadania albo Administrator.
            </p>
          )
        )}

        {recurring && (canManage || collaborators.some((c) => c.id === currentUserId)) && (
          <label className="flex cursor-pointer items-center gap-2 text-[12px] text-ink-soft">
            <input
              type="checkbox"
              checked={following}
              onChange={(e) => setFollowing(e.target.checked)}
              className="h-3.5 w-3.5 accent-[var(--accent)]"
            />
            Zmiany także w kolejnych wystąpieniach
          </label>
        )}

        {error && (
          <p className="rounded-lg border border-crit bg-crit-soft px-3 py-2 text-[13px] text-crit">
            {error}
          </p>
        )}
      </div>
    </Card>
  );
}
