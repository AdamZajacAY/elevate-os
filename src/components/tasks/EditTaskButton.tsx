"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Dialog, dialogField, dialogLabel, readError } from "@/components/crm/Dialog";
import { CRM_FILTER, isScheduledKind, taskKindNoun } from "@/lib/tasks";
import { TaskKindPicker } from "@/components/tasks/TaskKind";
import {
  MeetingDetailsFields,
  TaskTimingFields,
  adaptTiming,
  timingFromTask,
  timingToPayload,
  type ContactOption,
} from "@/components/tasks/TaskTimingFields";
import {
  PRIORITIES,
  PRIORITY_LABEL,
  TASK_STATUSES,
  TASK_STATUS_LABEL,
} from "@/lib/domain";

export type TaskFormValues = {
  id: string;
  code: string;
  title: string;
  description: string | null;
  status: string;
  priority: string;
  assigneeId: string | null;
  assigneeName: string | null;
  estimatedHours: number | null;
  kind: string;
  startAt: string | null;
  dueDate: string | null;
  hasTime: boolean;
  location: string | null;
  contactId: string | null;
};

/**
 * Edycja i usunięcie zadania. Do tej pory z interfejsu dało się zmienić
 * wyłącznie status — tytuł, opis, termin i wykonawca były nie do poprawienia,
 * mimo że trasa PATCH obsługiwała je od początku.
 */
export function EditTaskButton({
  task,
  assignees,
  canDelete,
  canReassign,
  isCrm,
  contacts,
}: {
  task: TaskFormValues;
  assignees: { id: string; fullName: string }[];
  canDelete: boolean;
  /** W zadaniu sprzedazowym wykonawce zmienia wylacznie Administrator (ta sama regula w API). */
  canReassign: boolean;
  /** Zadanie CRM: bez godzin (czas liczy sie do projektow) i zawsze z wykonawca. */
  isCrm: boolean;
  /** Kontakty klienta (tylko zadanie CRM) — "z kim" przy spotkaniu i callu. */
  contacts?: ContactOption[];
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  const [kind, setKind] = useState(task.kind);
  const [timing, setTiming] = useState(() => timingFromTask(task));
  const [location, setLocation] = useState(task.location ?? "");
  const [contactId, setContactId] = useState(task.contactId ?? "");
  const scheduled = isScheduledKind(kind);

  /** Okno zawsze startuje od zapisanego stanu — po odswiezeniu strony dane moga byc nowsze. */
  function openDialog() {
    setKind(task.kind);
    setTiming(timingFromTask(task));
    setLocation(task.location ?? "");
    setContactId(task.contactId ?? "");
    setError(null);
    setConfirmDelete(false);
    setOpen(true);
  }

  // Osoba kontaktowa, ktora zniknela z listy (np. zanonimizowana), zostaje jako opcja.
  const contactOptions =
    contacts && task.contactId && !contacts.some((c) => c.id === task.contactId)
      ? [
          ...contacts,
          { id: task.contactId, fullName: "(kontakt niedostępny)", position: null, phone: null, email: null },
        ]
      : contacts;

  async function save(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setPending(true);
    setError(null);

    const form = new FormData(e.currentTarget);
    const text = (k: string) => String(form.get(k) ?? "").trim();
    const est = text("estimatedHours");
    const when = timingToPayload(kind, timing);
    if ("error" in when) {
      setError(when.error);
      setPending(false);
      return;
    }

    // Pole wykonawcy i godzin wysylamy tylko tam, gdzie wolno je zmienic — zablokowane
    // pole nie trafia do FormData, a pusty string zostalby odczytany jako "odepnij".
    const res = await fetch(`/api/tasks/${task.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        title: text("title"),
        description: text("description"),
        status: text("status"),
        priority: text("priority"),
        ...(canReassign ? { assigneeId: text("assigneeId") || null } : {}),
        ...(isCrm ? {} : { estimatedHours: est === "" ? null : Number(est.replace(",", ".")) }),
        kind,
        ...when,
        // Zmiana na zwykle zadanie czysci szczegoly spotkania.
        location: scheduled ? location.trim() || null : null,
        // Osobe kontaktowa zmienia ten, kto widzi liste kontaktow klienta (dostep do CRM).
        ...(contacts !== undefined ? { contactId: scheduled ? contactId || null : null } : {}),
      }),
    });

    if (!res.ok) {
      setError(await readError(res, "Nie udało się zapisać zadania."));
      setPending(false);
      return;
    }
    setOpen(false);
    setPending(false);
    router.refresh();
  }

  async function remove() {
    setPending(true);
    const res = await fetch(`/api/tasks/${task.id}`, { method: "DELETE" });
    if (!res.ok) {
      setError(await readError(res, "Nie udało się usunąć zadania."));
      setPending(false);
      setConfirmDelete(false);
      return;
    }
    router.push(isCrm ? `/tasks?projekt=${CRM_FILTER}` : "/tasks");
    router.refresh();
  }

  return (
    <>
      <button
        onClick={openDialog}
        className="rounded-lg border border-border px-3.5 py-1.5 text-[13px] font-semibold text-ink-soft hover:bg-surface-2"
      >
        Edytuj
      </button>

      {open && (
        <Dialog title={`Edycja: ${task.code}`} onClose={() => setOpen(false)}>
          <form onSubmit={save} className="mt-5 space-y-4">
            <TaskKindPicker
              value={kind}
              onChange={(next) => {
                setKind(next);
                setTiming((prev) => adaptTiming(prev, next));
              }}
            />

            <label className="block">
              <span className={dialogLabel}>Tytuł</span>
              <input
                name="title"
                required
                minLength={3}
                defaultValue={task.title}
                className={dialogField}
              />
            </label>

            <TaskTimingFields kind={kind} value={timing} onChange={setTiming} />

            {scheduled && (
              <MeetingDetailsFields
                kind={kind}
                contacts={contactOptions}
                contactId={contactId}
                onContactChange={setContactId}
                location={location}
                onLocationChange={setLocation}
              />
            )}

            <div className="grid gap-4 sm:grid-cols-2">
              <label className="block">
                <span className={dialogLabel}>{scheduled ? "Prowadzi" : "Wykonawca"}</span>
                {canReassign ? (
                  <select
                    name="assigneeId"
                    className={dialogField}
                    defaultValue={task.assigneeId ?? ""}
                  >
                    {!isCrm && <option value="">nieprzypisane</option>}
                    {/* Wykonawca z nieaktywnym kontem zostaje na liscie, dopoki ktos go nie zmieni. */}
                    {task.assigneeId && !assignees.some((a) => a.id === task.assigneeId) && (
                      <option value={task.assigneeId}>{task.assigneeName ?? "(konto nieaktywne)"}</option>
                    )}
                    {assignees.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.fullName}
                      </option>
                    ))}
                  </select>
                ) : (
                  <>
                    <p className="mt-1.5 rounded-lg border border-border bg-surface-2 px-3 py-2 text-[14px] text-ink">
                      {task.assigneeName ?? "nieprzypisane"}
                    </p>
                    <span className="mt-1 block text-[11.5px] text-muted">
                      {isCrm
                        ? "Wykonawcę zadania sprzedażowego zmienia Administrator."
                        : "Wykonawcę zmienia opiekun projektu albo obecny wykonawca."}
                    </span>
                  </>
                )}
              </label>

              <label className="block">
                <span className={dialogLabel}>Priorytet</span>
                <select name="priority" className={dialogField} defaultValue={task.priority}>
                  {PRIORITIES.map((p) => (
                    <option key={p} value={p}>
                      {PRIORITY_LABEL[p]}
                    </option>
                  ))}
                </select>
              </label>

              <label className="block">
                <span className={dialogLabel}>Status</span>
                <select name="status" className={dialogField} defaultValue={task.status}>
                  {TASK_STATUSES.map((s) => (
                    <option key={s} value={s}>
                      {TASK_STATUS_LABEL[s]}
                    </option>
                  ))}
                </select>
              </label>

              {!isCrm && (
                <label className="block">
                  <span className={dialogLabel}>Godziny szacowane</span>
                  <input
                    name="estimatedHours"
                    inputMode="decimal"
                    defaultValue={task.estimatedHours ?? ""}
                    className={dialogField}
                  />
                </label>
              )}
            </div>

            <label className="block">
              <span className={dialogLabel}>Opis</span>
              <textarea
                name="description"
                rows={4}
                defaultValue={task.description ?? ""}
                className={dialogField}
              />
            </label>

            {error && (
              <p className="rounded-lg border border-crit bg-crit-soft px-3 py-2 text-[13px] text-crit">
                {error}
              </p>
            )}

            <div className="flex flex-wrap gap-3 pt-1">
              <button
                type="submit"
                disabled={pending}
                className="rounded-lg bg-accent-deep px-5 py-2.5 text-[14px] font-bold text-on-accent hover:opacity-90 disabled:opacity-50"
              >
                {pending ? "Zapisywanie…" : "Zapisz zmiany"}
              </button>
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="rounded-lg border border-border px-5 py-2.5 text-[14px] font-semibold text-ink-soft hover:bg-surface-2"
              >
                Anuluj
              </button>

              {canDelete && (
                <span className="ml-auto">
                  {confirmDelete ? (
                    <button
                      type="button"
                      onClick={remove}
                      disabled={pending}
                      className="rounded-lg bg-crit px-4 py-2.5 text-[13px] font-bold text-white hover:opacity-90"
                    >
                      Potwierdzam usunięcie
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmDelete(true)}
                      className="rounded-lg px-4 py-2.5 text-[13px] font-semibold text-muted hover:text-crit"
                    >
                      Usuń {taskKindNoun(kind)}…
                    </button>
                  )}
                </span>
              )}
            </div>

            {confirmDelete && (
              <p className="rounded-lg border border-crit bg-crit-soft px-3 py-2 text-[12.5px] text-crit">
                {isCrm
                  ? "Usunięcie skasuje też komentarze i listę współpracowników zadania."
                  : "Usunięcie skasuje też komentarze zadania. Zarejestrowane godziny zostaną w projekcie — odłączą się od zadania, ale nie znikną z rentowności."}
              </p>
            )}
          </form>
        </Dialog>
      )}
    </>
  );
}
