"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Pill } from "@/components/ui/Pill";
import { readError } from "@/components/crm/Dialog";
import { AGREEMENT_STATUSES, AGREEMENT_STATUS_LABEL, type AgreementStatus } from "@/lib/domain";

type Field = "contractStatus" | "ndaStatus";

const FIELDS: { key: Field; label: string }[] = [
  { key: "contractStatus", label: "Umowa" },
  { key: "ndaStatus", label: "NDA" },
];

const TONE: Record<AgreementStatus, "good" | "warn" | "neutral"> = {
  TAK: "good",
  NIE: "neutral",
  W_TRAKCIE: "warn",
};

const ACTIVE_CLASS: Record<AgreementStatus, string> = {
  TAK: "bg-good-soft text-good",
  NIE: "bg-surface-2 text-ink",
  W_TRAKCIE: "bg-warn-soft text-warn",
};

function asStatus(value: string | null): AgreementStatus | null {
  return value && (AGREEMENT_STATUSES as readonly string[]).includes(value)
    ? (value as AgreementStatus)
    : null;
}

/**
 * Formalnosci z klientem: umowa i NDA. Zmienia opiekun klienta albo Administrator
 * (to samo sprawdza trasa PATCH); pozostali widza status tylko do odczytu.
 */
export function ClientAgreements({
  clientId,
  contractStatus,
  ndaStatus,
  canEdit,
}: {
  clientId: string;
  contractStatus: string | null;
  ndaStatus: string | null;
  canEdit: boolean;
}) {
  const router = useRouter();
  const [values, setValues] = useState<Record<Field, AgreementStatus | null>>({
    contractStatus: asStatus(contractStatus),
    ndaStatus: asStatus(ndaStatus),
  });
  const [pending, setPending] = useState<Field | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function choose(field: Field, value: AgreementStatus) {
    if (values[field] === value || pending) return;
    const previous = values[field];
    setValues((v) => ({ ...v, [field]: value }));
    setPending(field);
    setError(null);

    const res = await fetch(`/api/clients/${clientId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ [field]: value }),
    });
    setPending(null);
    if (!res.ok) {
      setValues((v) => ({ ...v, [field]: previous }));
      setError(await readError(res, "Nie udało się zapisać statusu."));
      return;
    }
    router.refresh();
  }

  return (
    <div className="mt-3 flex flex-wrap items-center gap-x-5 gap-y-2">
      {FIELDS.map((f) => {
        const current = values[f.key];
        return (
          <div key={f.key} className="flex items-center gap-2">
            <span className="text-[11px] font-bold uppercase tracking-wide text-muted">
              {f.label}
            </span>
            {canEdit ? (
              <div
                role="radiogroup"
                aria-label={`${f.label} — status`}
                className={`inline-flex rounded-lg border border-border bg-surface p-0.5 ${
                  pending === f.key ? "opacity-60" : ""
                }`}
              >
                {AGREEMENT_STATUSES.map((s) => {
                  const active = current === s;
                  return (
                    <button
                      key={s}
                      type="button"
                      role="radio"
                      aria-checked={active}
                      disabled={pending !== null}
                      onClick={() => choose(f.key, s)}
                      className={`px-2.5 py-1 text-[12px] font-semibold transition-colors ${
                        active ? ACTIVE_CLASS[s] : "text-muted hover:text-ink"
                      }`}
                    >
                      {AGREEMENT_STATUS_LABEL[s]}
                    </button>
                  );
                })}
              </div>
            ) : (
              <Pill tone={current ? TONE[current] : "neutral"}>
                {current ? AGREEMENT_STATUS_LABEL[current] : "nie ustalono"}
              </Pill>
            )}
          </div>
        );
      })}
      {!canEdit && (
        <span className="text-[11.5px] text-muted">zmienia opiekun klienta albo Administrator</span>
      )}
      {error && <span className="text-[12px] text-crit">{error}</span>}
    </div>
  );
}
