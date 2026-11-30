"use client";

import { useMemo, useState } from "react";
import { Dialog, dialogField, dialogLabel, readError } from "@/components/crm/Dialog";
import { DateField } from "@/components/ui/DateField";
import { PRIORITIES, PRIORITY_LABEL } from "@/lib/domain";
import { defaultCrmAssignee, selfServiceCrmAssignees, type CrmOwners } from "@/lib/tasks";

/** Klient (i jego otwarte szanse), przy ktorym zaklada sie zadanie. */
export type CrmTaskContext = {
  clientId: string;
  clientName: string;
  clientOwnerId: string | null;
  opportunities: { id: string; title: string; ownerId: string | null }[];
};

export type CrmUser = { id: string; fullName: string };

/**
 * Nowe zadanie sprzedazowe — przy kliencie albo konkretnej szansie.
 *
 * Wykonawca ustawia sie sam: opiekun szansy, opiekun klienta, a bez nich osoba
 * zakladajaca. Bez uprawnien administratora da sie wybrac tylko miedzy soba
 * a opiekunem — kazdego innego wskazuje Administrator (te sama regule egzekwuje API).
 */
export function CrmTaskDialog({
  context,
  defaultOpportunityId,
  users,
  currentUser,
  onClose,
  onCreated,
}: {
  context: CrmTaskContext;
  defaultOpportunityId?: string | null;
  /** Aktywni uzytkownicy. */
  users: CrmUser[];
  currentUser: { id: string; isAdmin: boolean };
  onClose: () => void;
  onCreated: () => void;
}) {
  const [opportunityId, setOpportunityId] = useState(defaultOpportunityId ?? "");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  const isActive = (id: string) => users.some((u) => u.id === id);
  const nameOf = (id: string) => users.find((u) => u.id === id)?.fullName ?? "—";

  const opportunity = context.opportunities.find((o) => o.id === opportunityId) ?? null;
  const owners: CrmOwners = {
    opportunityOwnerId: opportunity?.ownerId ?? null,
    clientOwnerId: context.clientOwnerId,
  };
  const autoAssignee = defaultCrmAssignee(owners, currentUser.id, isActive);
  const allowed = currentUser.isAdmin
    ? users.map((u) => u.id)
    : selfServiceCrmAssignees(owners, currentUser.id, isActive);

  // Wybor reczny pamietamy tylko, dopoki miesci sie w dozwolonych — zmiana szansy
  // moze zmienic opiekuna, a wtedy wracamy do automatu.
  const [picked, setPicked] = useState<string | null>(null);
  const assigneeId = picked && allowed.includes(picked) ? picked : autoAssignee;

  const [collaborators, setCollaborators] = useState<string[]>([]);
  const activeCollaborators = collaborators.filter((id) => id !== assigneeId);
  const collaboratorOptions = useMemo(
    () => users.filter((u) => u.id !== assigneeId && !collaborators.includes(u.id)),
    [users, assigneeId, collaborators],
  );

  /** Dopisek przy nazwisku — skad dana osoba jest na liscie. */
  function roleHint(id: string): string {
    const hints: string[] = [];
    if (id === currentUser.id) hints.push("Ty");
    if (id === owners.opportunityOwnerId) hints.push("opiekun szansy");
    if (id === owners.clientOwnerId) hints.push("opiekun klienta");
    return hints.length > 0 ? ` (${hints.join(", ")})` : "";
  }

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setPending(true);
    setError(null);

    const form = new FormData(e.currentTarget);
    const text = (k: string) => String(form.get(k) ?? "").trim();

    const res = await fetch("/api/tasks", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        clientId: context.clientId,
        opportunityId: opportunityId || null,
        title: text("title"),
        description: text("description"),
        priority: text("priority"),
        dueDate: text("dueDate") || null,
        assigneeId,
        collaboratorIds: activeCollaborators,
      }),
    });

    if (!res.ok) {
      setError(await readError(res, "Nie udało się dodać zadania."));
      setPending(false);
      return;
    }
    onCreated();
  }

  return (
    <Dialog title={`Nowe zadanie · ${context.clientName}`} onClose={onClose}>
      <form onSubmit={onSubmit} className="mt-5 space-y-4">
        <label className="block">
          <span className={dialogLabel}>Dotyczy</span>
          <select
            value={opportunityId}
            onChange={(e) => setOpportunityId(e.target.value)}
            className={dialogField}
          >
            <option value="">Klient ogólnie</option>
            {context.opportunities.length > 0 && (
              <optgroup label="Szansa sprzedażowa">
                {context.opportunities.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.title}
                  </option>
                ))}
              </optgroup>
            )}
          </select>
        </label>

        <label className="block">
          <span className={dialogLabel}>Tytuł</span>
          <input
            name="title"
            required
            minLength={3}
            maxLength={200}
            autoFocus
            placeholder="np. Wysłać ofertę po rozmowie"
            className={dialogField}
          />
        </label>

        <div className="grid gap-4 sm:grid-cols-2">
          <div className="block sm:col-span-2">
            <span className={dialogLabel}>Wykonawca</span>
            {allowed.length > 1 ? (
              <select
                value={assigneeId}
                onChange={(e) => setPicked(e.target.value)}
                className={dialogField}
                aria-label="Wykonawca"
              >
                {users
                  .filter((u) => allowed.includes(u.id))
                  .map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.fullName}
                      {roleHint(u.id)}
                    </option>
                  ))}
              </select>
            ) : (
              <p className="mt-1.5 rounded-lg border border-border bg-surface-2 px-3 py-2 text-[14px] text-ink">
                {nameOf(assigneeId)}
                <span className="text-muted">{roleHint(assigneeId)}</span>
              </p>
            )}
            <span className="mt-1 block text-[11.5px] text-muted">
              {assigneeId === autoAssignee
                ? owners.opportunityOwnerId && assigneeId === owners.opportunityOwnerId
                  ? "Automatycznie: opiekun szansy."
                  : owners.clientOwnerId && assigneeId === owners.clientOwnerId
                    ? "Automatycznie: opiekun klienta."
                    : "Automatycznie: osoba zakładająca — klient nie ma aktywnego opiekuna."
                : "Wybrane ręcznie."}
              {!currentUser.isAdmin && " Innego wykonawcę może wskazać Administrator."}
            </span>
          </div>

          <label className="block">
            <span className={dialogLabel}>Priorytet</span>
            <select name="priority" className={dialogField} defaultValue="MEDIUM">
              {PRIORITIES.map((p) => (
                <option key={p} value={p}>
                  {PRIORITY_LABEL[p]}
                </option>
              ))}
            </select>
          </label>

          <label className="block">
            <span className={dialogLabel}>Termin</span>
            <DateField name="dueDate" className={dialogField} />
          </label>
        </div>

        <div>
          <span className={dialogLabel}>Współpracownicy</span>
          {activeCollaborators.length > 0 && (
            <ul className="mt-1.5 flex flex-wrap gap-1.5">
              {activeCollaborators.map((id) => (
                <li
                  key={id}
                  className="inline-flex items-center gap-1.5 rounded-full bg-accent-soft py-0.5 pl-2.5 pr-1 text-[12px] font-semibold text-accent"
                >
                  {nameOf(id)}
                  <button
                    type="button"
                    onClick={() => setCollaborators((prev) => prev.filter((x) => x !== id))}
                    aria-label={`Usuń współpracownika ${nameOf(id)}`}
                    className="rounded-full px-1.5 leading-none hover:bg-accent hover:text-white"
                  >
                    ×
                  </button>
                </li>
              ))}
            </ul>
          )}
          <select
            value=""
            onChange={(e) => {
              const id = e.target.value;
              if (id) setCollaborators((prev) => [...prev, id]);
            }}
            className={dialogField}
            aria-label="Dodaj współpracownika"
          >
            <option value="">
              {collaboratorOptions.length > 0 ? "Dodaj współpracownika…" : "Brak kolejnych osób"}
            </option>
            {collaboratorOptions.map((u) => (
              <option key={u.id} value={u.id}>
                {u.fullName}
              </option>
            ))}
          </select>
        </div>

        <label className="block">
          <span className={dialogLabel}>Opis</span>
          <textarea name="description" rows={3} className={dialogField} />
        </label>

        {error && (
          <p className="rounded-lg border border-crit bg-crit-soft px-3 py-2 text-[13px] text-crit">
            {error}
          </p>
        )}

        <div className="flex gap-3 pt-1">
          <button
            type="submit"
            disabled={pending}
            className="rounded-lg bg-accent-deep px-5 py-2.5 text-[14px] font-bold text-white hover:opacity-90 disabled:opacity-50"
          >
            {pending ? "Zapisywanie…" : "Dodaj zadanie"}
          </button>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-border px-5 py-2.5 text-[14px] font-semibold text-ink-soft hover:bg-surface-2"
          >
            Anuluj
          </button>
        </div>
      </form>
    </Dialog>
  );
}
