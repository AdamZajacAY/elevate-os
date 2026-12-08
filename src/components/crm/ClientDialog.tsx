"use client";

import { useRef, useState } from "react";
import { Dialog, dialogField, dialogLabel, readError } from "@/components/crm/Dialog";
import { RegistryLookup } from "@/components/crm/RegistryLookup";
import type { RegistryResult } from "@/lib/registry";
import {
  CLIENT_SEGMENTS,
  CLIENT_SEGMENT_LABEL,
  CLIENT_STATUSES,
  CLIENT_STATUS_LABEL,
} from "@/lib/domain";

export type ClientFormValues = {
  id: string;
  name: string;
  industry: string | null;
  segment: string;
  status: string;
  nip: string | null;
  city: string | null;
  website: string | null;
  notes: string | null;
  ownerId: string | null;
};

/**
 * Okno klienta — jedno dla dodawania i edycji.
 *
 * Osobne komponenty na "nowy" i "edytuj" znaczyłyby dwa zestawy tych samych pól,
 * które rozjeżdżają się przy pierwszej zmianie w formularzu. Tryb wynika
 * z obecności `client`: jest — edytujemy (PATCH), nie ma — tworzymy (POST).
 */
export function ClientDialog({
  client,
  owners,
  currentUserId,
  canAssignOwner = true,
  onClose,
  onSaved,
}: {
  client?: ClientFormValues;
  /** Aktywni uzytkownicy — kandydaci na opiekuna. */
  owners: { id: string; fullName: string }[];
  /** Nowy klient domyslnie dostaje opiekuna w osobie zakladajacego. */
  currentUserId: string;
  /**
   * Wybor opiekuna — Partner i Administrator. Konsultant zaklada klientow na siebie
   * i nie zmienia opiekuna: pole znika, a formularz w ogole go nie wysyla.
   */
  canAssignOwner?: boolean;
  onClose: () => void;
  onSaved: () => void;
}) {
  const isEdit = !!client;
  const formRef = useRef<HTMLFormElement>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  /** Wynik z rejestru wpisuje się do pól — bez ręcznego przepisywania. */
  function fillFromRegistry(data: RegistryResult) {
    const form = formRef.current;
    if (!form) return;
    const set = (name: string, value: string | null) => {
      const input = form.elements.namedItem(name);
      if (input instanceof HTMLInputElement && value) input.value = value;
    };
    set("name", data.name);
    set("nip", data.nip);
    set("city", data.city);
  }

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setPending(true);
    setError(null);

    const form = new FormData(e.currentTarget);
    const text = (key: string) => String(form.get(key) ?? "").trim();

    const res = await fetch(isEdit ? `/api/clients/${client.id}` : "/api/clients", {
      method: isEdit ? "PATCH" : "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: text("name"),
        industry: text("industry"),
        segment: text("segment"),
        status: text("status"),
        nip: text("nip"),
        city: text("city"),
        website: text("website"),
        notes: text("notes"),
        ...(canAssignOwner ? { ownerId: text("ownerId") || null } : {}),
      }),
    });

    if (!res.ok) {
      setError(await readError(res, "Nie udało się zapisać klienta."));
      setPending(false);
      return;
    }
    onSaved();
  }

  return (
    <Dialog title={isEdit ? `Edycja: ${client.name}` : "Nowy klient"} onClose={onClose}>
      <form ref={formRef} onSubmit={onSubmit} className="mt-5 space-y-4">
        {/* Przy edycji rejestr też się przydaje — dane firmowe się zmieniają. */}
        <RegistryLookup onResult={fillFromRegistry} />

        <label className="block">
          <span className={dialogLabel}>Nazwa firmy</span>
          <input
            name="name"
            required
            minLength={2}
            defaultValue={client?.name ?? ""}
            className={dialogField}
          />
        </label>

        <div className="grid gap-4 sm:grid-cols-2">
          <label className="block">
            <span className={dialogLabel}>Branża</span>
            <input name="industry" defaultValue={client?.industry ?? ""} className={dialogField} />
          </label>
          <label className="block">
            <span className={dialogLabel}>Miasto</span>
            <input name="city" defaultValue={client?.city ?? ""} className={dialogField} />
          </label>
          <label className="block">
            <span className={dialogLabel}>Segment</span>
            <select
              name="segment"
              className={dialogField}
              defaultValue={client?.segment ?? "STANDARDOWY"}
            >
              {CLIENT_SEGMENTS.map((s) => (
                <option key={s} value={s}>
                  {CLIENT_SEGMENT_LABEL[s]}
                </option>
              ))}
            </select>
          </label>
          <label className="block">
            <span className={dialogLabel}>Status współpracy</span>
            <select
              name="status"
              className={dialogField}
              defaultValue={client?.status ?? "PROSPEKT"}
            >
              {CLIENT_STATUSES.map((s) => (
                <option key={s} value={s}>
                  {CLIENT_STATUS_LABEL[s]}
                </option>
              ))}
            </select>
          </label>
          {!canAssignOwner ? (
            <p className="text-[12.5px] text-muted sm:col-span-2">
              {isEdit
                ? "Opiekuna klienta zmienia Partner albo Administrator."
                : "Zostaniesz opiekunem tego klienta — zadania z jego karty trafią do Ciebie."}
            </p>
          ) : (
          <label className="block sm:col-span-2">
            <span className={dialogLabel}>Opiekun klienta</span>
            <select
              name="ownerId"
              className={dialogField}
              defaultValue={client ? (client.ownerId ?? "") : currentUserId}
            >
              <option value="">bez opiekuna</option>
              {/* Opiekun nieaktywny (np. po odejsciu) zostaje widoczny, dopoki ktos go nie zmieni. */}
              {client?.ownerId && !owners.some((o) => o.id === client.ownerId) && (
                <option value={client.ownerId}>(konto nieaktywne)</option>
              )}
              {owners.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.fullName}
                </option>
              ))}
            </select>
            <span className="mt-1 block text-[11.5px] text-muted">
              Zadania zakładane na karcie klienta trafiają domyślnie do opiekuna.
            </span>
          </label>
          )}
          <label className="block">
            <span className={dialogLabel}>NIP</span>
            <input
              name="nip"
              inputMode="numeric"
              pattern="\d{10}"
              defaultValue={client?.nip ?? ""}
              className={dialogField}
            />
          </label>
          <label className="block">
            <span className={dialogLabel}>Strona www</span>
            <input name="website" defaultValue={client?.website ?? ""} className={dialogField} />
          </label>
        </div>

        <label className="block">
          <span className={dialogLabel}>Notatka</span>
          <textarea
            name="notes"
            rows={3}
            defaultValue={client?.notes ?? ""}
            className={dialogField}
          />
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
            className="rounded-lg bg-accent-deep px-5 py-2.5 text-[14px] font-bold text-on-accent hover:opacity-90 disabled:opacity-50"
          >
            {pending ? "Zapisywanie…" : isEdit ? "Zapisz zmiany" : "Dodaj klienta"}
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
