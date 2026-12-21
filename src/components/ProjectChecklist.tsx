"use client";

import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Card, CardHeader } from "@/components/ui/Card";
import { EmptyState } from "@/components/ui/EmptyState";
import { PHASES, PHASE_LABEL, type Phase } from "@/lib/domain";

type Item = {
  id: string;
  label: string;
  phase: string;
  isDone: boolean;
};

const input =
  "w-full rounded-lg border border-border bg-bg px-2.5 py-1.5 text-[13px] text-ink outline-none focus:border-accent";
const select =
  "rounded-lg border border-border bg-bg px-2 py-1.5 text-[12.5px] text-ink outline-none focus:border-accent";
const smallButton =
  "rounded-lg px-3 py-1.5 text-[12.5px] font-semibold disabled:opacity-50";

async function errorOf(res: Response, fallback: string): Promise<string> {
  const body = await res.json().catch(() => ({}));
  const detail = Array.isArray(body.details) ? body.details[0]?.message : null;
  return detail ?? body.error ?? fallback;
}

/**
 * Checklista projektu: pozycje z szablonu typu uslugi plus wlasne. Odhaczac moze
 * zespol projektu; dodawac, zmieniac i usuwac pozycje — opiekun projektu
 * (`canEdit`, ta sama regula co w API).
 */
export function ProjectChecklist({
  projectId,
  projectPhase,
  canEdit,
  items,
}: {
  projectId: string;
  projectPhase: string;
  canEdit: boolean;
  items: Item[];
}) {
  const router = useRouter();
  const [, startTransition] = useTransition();
  // Stan lokalny, zeby odhaczenie i usuniecie byly natychmiastowe; serwer potwierdza w tle.
  const [state, setState] = useState<Record<string, boolean>>(
    Object.fromEntries(items.map((i) => [i.id, i.isDone])),
  );
  const [removed, setRemoved] = useState<Set<string>>(new Set());
  const [editing, setEditing] = useState<{ id: string; label: string; phase: string } | null>(null);
  const [draft, setDraft] = useState("");
  const [draftPhase, setDraftPhase] = useState(
    (PHASES as readonly string[]).includes(projectPhase) ? projectPhase : "EXPLORE",
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setState(Object.fromEntries(items.map((i) => [i.id, i.isDone])));
    setRemoved(new Set());
  }, [items]);

  const refresh = () => startTransition(() => router.refresh());
  const visible = items.filter((i) => !removed.has(i.id));

  async function toggle(id: string, next: boolean) {
    setState((prev) => ({ ...prev, [id]: next }));
    const res = await fetch(`/api/checklist/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ isDone: next }),
    });
    if (!res.ok) {
      setState((prev) => ({ ...prev, [id]: !next })); // cofnij przy odmowie serwera
      return;
    }
    refresh();
  }

  async function add(e: React.FormEvent) {
    e.preventDefault();
    const label = draft.trim();
    if (label.length < 2) {
      setError("Pozycja checklisty ma minimum 2 znaki.");
      return;
    }
    setBusy(true);
    setError(null);
    const res = await fetch("/api/checklist", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ projectId, label, phase: draftPhase }),
    });
    setBusy(false);
    if (!res.ok) {
      setError(await errorOf(res, "Nie udało się dodać pozycji."));
      return;
    }
    setDraft("");
    refresh();
  }

  async function saveEdit(e: React.FormEvent) {
    e.preventDefault();
    if (!editing) return;
    const original = items.find((i) => i.id === editing.id);
    const label = editing.label.trim();
    if (label.length < 2) {
      setError("Pozycja checklisty ma minimum 2 znaki.");
      return;
    }
    const patch = {
      ...(label !== original?.label ? { label } : {}),
      ...(editing.phase !== original?.phase ? { phase: editing.phase } : {}),
    };
    if (Object.keys(patch).length === 0) {
      setEditing(null);
      return;
    }
    setBusy(true);
    setError(null);
    const res = await fetch(`/api/checklist/${editing.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(patch),
    });
    setBusy(false);
    if (!res.ok) {
      setError(await errorOf(res, "Nie udało się zapisać zmiany."));
      return;
    }
    setEditing(null);
    refresh();
  }

  async function remove(item: Item) {
    if (!window.confirm(`Usunąć pozycję „${item.label}” z checklisty?`)) return;
    setError(null);
    setRemoved((prev) => new Set(prev).add(item.id));
    const res = await fetch(`/api/checklist/${item.id}`, { method: "DELETE" });
    if (!res.ok) {
      setRemoved((prev) => {
        const next = new Set(prev);
        next.delete(item.id);
        return next;
      });
      setError(await errorOf(res, "Nie udało się usunąć pozycji."));
      return;
    }
    refresh();
  }

  const done = visible.filter((i) => state[i.id]).length;

  return (
    <Card>
      <CardHeader
        title="Checklista"
        subtitle={
          visible.length === 0
            ? canEdit
              ? "Dodaj pierwsze pozycje"
              : "Brak pozycji"
            : `${done} z ${visible.length} odhaczonych`
        }
      />
      <div className="p-3">
        {error && (
          <p role="alert" className="mx-2.5 mb-2 rounded-lg border border-crit bg-crit-soft px-3 py-2 text-[12.5px] text-crit">
            {error}
          </p>
        )}

        {visible.length === 0 ? (
          <EmptyState
            title="Checklista pusta"
            hint={
              canEdit
                ? "Dodaj pozycje poniżej albo zaimportuj je z pliku — przycisk „Importuj” przy zadaniach, arkusz „Checklista”."
                : "Szablon dla tego typu usługi nie został jeszcze zdefiniowany."
            }
          />
        ) : (
          PHASES.map((phase) => {
            const group = visible.filter((i) => i.phase === phase);
            if (group.length === 0) return null;
            return (
              <div key={phase} className="mb-3 last:mb-0">
                <p className="mx-2.5 mb-1 font-mono text-[10px] uppercase tracking-wider text-muted">
                  {PHASE_LABEL[phase]}
                </p>
                <ul>
                  {group.map((item) =>
                    editing?.id === item.id ? (
                      <li key={item.id} className="px-2.5 py-1.5">
                        <form
                          onSubmit={saveEdit}
                          onKeyDown={(e) => e.key === "Escape" && setEditing(null)}
                          className="flex flex-wrap items-center gap-2"
                        >
                          <input
                            autoFocus
                            aria-label="Treść pozycji"
                            value={editing.label}
                            maxLength={300}
                            onChange={(e) => setEditing({ ...editing, label: e.target.value })}
                            className={`${input} min-w-[180px] flex-1`}
                          />
                          <select
                            aria-label="Faza"
                            value={editing.phase}
                            onChange={(e) => setEditing({ ...editing, phase: e.target.value })}
                            className={select}
                          >
                            {PHASES.map((p) => (
                              <option key={p} value={p}>
                                {PHASE_LABEL[p]}
                              </option>
                            ))}
                          </select>
                          <button
                            type="submit"
                            disabled={busy}
                            className={`${smallButton} bg-accent-deep text-on-accent hover:opacity-90`}
                          >
                            Zapisz
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditing(null)}
                            className={`${smallButton} border border-border text-ink-soft hover:bg-surface-2`}
                          >
                            Anuluj
                          </button>
                        </form>
                      </li>
                    ) : (
                      <li key={item.id} className="group flex items-start gap-1 rounded-xl hover:bg-surface-2">
                        <label className="flex min-w-0 flex-1 cursor-pointer items-start gap-2.5 px-2.5 py-1.5">
                          <input
                            type="checkbox"
                            checked={state[item.id] ?? false}
                            onChange={(e) => toggle(item.id, e.target.checked)}
                            className="mt-0.5 h-4 w-4 shrink-0 accent-[var(--accent-deep)]"
                          />
                          <span
                            className={`text-[13px] ${
                              state[item.id] ? "text-muted line-through" : "text-ink-soft"
                            }`}
                          >
                            {item.label}
                          </span>
                        </label>
                        {canEdit && (
                          // Na telefonie zawsze widoczne (brak najechania), na komputerze po najechaniu.
                          <span className="flex shrink-0 gap-0.5 py-1 pr-1.5 sm:opacity-0 sm:group-hover:opacity-100 sm:group-focus-within:opacity-100">
                            <button
                              type="button"
                              onClick={() => {
                                setError(null);
                                setEditing({ id: item.id, label: item.label, phase: item.phase });
                              }}
                              aria-label={`Edytuj pozycję: ${item.label}`}
                              title="Edytuj"
                              className="rounded-md px-1.5 py-0.5 text-[12px] text-muted hover:bg-bg hover:text-accent"
                            >
                              ✎
                            </button>
                            <button
                              type="button"
                              onClick={() => remove(item)}
                              aria-label={`Usuń pozycję: ${item.label}`}
                              title="Usuń"
                              className="rounded-md px-1.5 py-0.5 text-[13px] text-muted hover:bg-bg hover:text-crit"
                            >
                              ×
                            </button>
                          </span>
                        )}
                      </li>
                    ),
                  )}
                </ul>
              </div>
            );
          })
        )}

        {canEdit && (
          <form onSubmit={add} className="mx-2.5 mt-3 flex flex-wrap items-center gap-2 border-t border-border pt-3">
            <input
              aria-label="Nowa pozycja checklisty"
              placeholder="Nowa pozycja checklisty…"
              value={draft}
              maxLength={300}
              onChange={(e) => setDraft(e.target.value)}
              className={`${input} min-w-[180px] flex-1`}
            />
            <select
              aria-label="Faza nowej pozycji"
              value={draftPhase}
              onChange={(e) => setDraftPhase(e.target.value as Phase)}
              className={select}
            >
              {PHASES.map((p) => (
                <option key={p} value={p}>
                  {PHASE_LABEL[p]}
                </option>
              ))}
            </select>
            <button
              type="submit"
              disabled={busy || draft.trim().length === 0}
              className={`${smallButton} bg-accent-deep text-on-accent hover:opacity-90`}
            >
              Dodaj
            </button>
          </form>
        )}
      </div>
    </Card>
  );
}
