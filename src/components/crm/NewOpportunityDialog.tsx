"use client";

import { useState } from "react";
import { Dialog, dialogField, dialogLabel, readError } from "@/components/crm/Dialog";
import {
  LEAD_SOURCES,
  LEAD_SOURCE_LABEL,
  OPPORTUNITY_STAGES,
  OPPORTUNITY_STAGE_LABEL,
  SERVICE_TYPES,
  SERVICE_TYPE_LABEL,
  isTerminalStage,
} from "@/lib/domain";
import { DateField } from "@/components/ui/DateField";
import type { OpportunityRow } from "@/components/crm/CrmPipeline";

function toDateInput(value: string | null | undefined): string {
  if (!value) return "";
  const d = new Date(value);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/**
 * Formularz szansy — zakladanie i edycja.
 *
 * Kanal i data pozyskania leada zasilaja analize sprzedazy w module Cele i KPI.
 * Edycja istnieje glownie po to, zeby dalo sie je uzupelnic na szansach, ktore
 * powstaly, zanim te pola byly w systemie — takze na juz rozstrzygnietych.
 */
export function NewOpportunityDialog({
  clients,
  owners,
  showMoney,
  canAssignOwner = true,
  initial,
  onClose,
  onCreated,
}: {
  clients: { id: string; name: string }[];
  owners: { id: string; fullName: string }[];
  showMoney: boolean;
  /** Konsultant zaklada szanse na siebie i nie zmienia opiekuna — pola nie ma, nie jest wysylane. */
  canAssignOwner?: boolean;
  /** Szansa do edycji; bez niej formularz zaklada nowa */
  initial?: OpportunityRow;
  onClose: () => void;
  onCreated: () => void;
}) {
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const editing = !!initial;

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setPending(true);
    setError(null);

    const form = new FormData(e.currentTarget);
    const text = (key: string) => String(form.get(key) ?? "").trim();
    const value = text("value");

    const common = {
      title: text("title"),
      serviceType: text("serviceType") || null,
      probability: Number(text("probability") || 30),
      expectedCloseDate: text("expectedCloseDate") || null,
      ...(canAssignOwner ? { ownerId: text("ownerId") || null } : {}),
      notes: text("notes"),
      source: text("source") || null,
      leadDate: text("leadDate") || null,
      ...(showMoney ? { value: value === "" ? null : Number(value.replace(",", ".")) } : {}),
    };

    const res = editing
      ? await fetch(`/api/opportunities/${initial.id}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(common),
        })
      : await fetch("/api/opportunities", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ ...common, clientId: text("clientId"), stage: text("stage") }),
        });

    if (!res.ok) {
      setError(await readError(res, "Nie udało się zapisać szansy."));
      setPending(false);
      return;
    }
    onCreated();
  }

  return (
    <Dialog title={editing ? "Edycja szansy sprzedażowej" : "Nowa szansa sprzedażowa"} onClose={onClose}>
      <form onSubmit={onSubmit} className="mt-5 space-y-4">
        {editing ? (
          <p className="text-[13px] text-muted">
            Klient: <span className="text-ink">{initial.clientName}</span>
          </p>
        ) : (
          <label className="block">
            <span className={dialogLabel}>Klient</span>
            <select name="clientId" required className={dialogField} defaultValue="">
              <option value="" disabled>
                Wybierz klienta…
              </option>
              {clients.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </label>
        )}

        <label className="block">
          <span className={dialogLabel}>Tytuł szansy</span>
          <input
            name="title"
            required
            minLength={3}
            defaultValue={initial?.title}
            className={dialogField}
          />
        </label>

        <div className="grid gap-4 sm:grid-cols-2">
          <label className="block">
            <span className={dialogLabel}>Kanał pozyskania</span>
            <select name="source" className={dialogField} defaultValue={initial?.source ?? ""}>
              <option value="">nieokreślony</option>
              {LEAD_SOURCES.map((s) => (
                <option key={s} value={s}>
                  {LEAD_SOURCE_LABEL[s]}
                </option>
              ))}
            </select>
          </label>

          <label className="block">
            <span className={dialogLabel}>Data pozyskania leada</span>
            <DateField
              name="leadDate"
              defaultValue={editing ? toDateInput(initial.leadDate) : toDateInput(new Date().toISOString())}
              className={dialogField}
            />
          </label>

          {!editing && (
            <label className="block">
              <span className={dialogLabel}>Etap pipeline&apos;u</span>
              <select name="stage" className={dialogField} defaultValue="KONSULTACJE">
                {OPPORTUNITY_STAGES.filter((s) => !isTerminalStage(s)).map((s) => (
                  <option key={s} value={s}>
                    {OPPORTUNITY_STAGE_LABEL[s]}
                  </option>
                ))}
              </select>
            </label>
          )}

          <label className="block">
            <span className={dialogLabel}>Typ usługi</span>
            <select name="serviceType" className={dialogField} defaultValue={initial?.serviceType ?? ""}>
              <option value="">nieokreślony</option>
              {SERVICE_TYPES.map((s) => (
                <option key={s} value={s}>
                  {SERVICE_TYPE_LABEL[s]}
                </option>
              ))}
            </select>
          </label>

          {showMoney && (
            <label className="block">
              <span className={dialogLabel}>Wartość (PLN)</span>
              <input
                name="value"
                inputMode="decimal"
                defaultValue={initial?.value ?? ""}
                className={dialogField}
              />
            </label>
          )}

          <label className="block">
            <span className={dialogLabel}>Prawdopodobieństwo (%)</span>
            <input
              name="probability"
              type="number"
              min={0}
              max={100}
              defaultValue={initial?.probability ?? 30}
              className={dialogField}
            />
          </label>

          <label className="block">
            <span className={dialogLabel}>Spodziewane zamknięcie</span>
            <DateField
              name="expectedCloseDate"
              defaultValue={toDateInput(initial?.expectedCloseDate)}
              className={dialogField}
            />
          </label>

          {canAssignOwner ? (
            <label className="block">
              <span className={dialogLabel}>Opiekun</span>
              <select name="ownerId" className={dialogField} defaultValue={initial?.ownerId ?? ""}>
                <option value="">{editing ? "bez opiekuna" : "ja"}</option>
                {owners.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.fullName}
                  </option>
                ))}
              </select>
            </label>
          ) : (
            <div className="block">
              <span className={dialogLabel}>Opiekun</span>
              <p className="mt-2 text-[13px] text-ink-soft">
                {editing ? (initial?.ownerName ?? "bez opiekuna") : "Ty"}
              </p>
            </div>
          )}
        </div>

        <label className="block">
          <span className={dialogLabel}>Ustalenia</span>
          <textarea name="notes" rows={3} defaultValue={initial?.notes ?? ""} className={dialogField} />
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
            {pending ? "Zapisywanie…" : editing ? "Zapisz zmiany" : "Dodaj szansę"}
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
