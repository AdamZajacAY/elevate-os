"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Card, CardHeader } from "@/components/ui/Card";
import { EmptyState } from "@/components/ui/EmptyState";
import { readError } from "@/components/crm/Dialog";
import { formatDateTime } from "@/lib/format";
import { notesWord, splitLinks } from "@/lib/discussion";
import type { DiscussionRef } from "@/components/discussion/CommentThread";

export type NoteView = {
  id: string;
  title: string | null;
  body: string;
  isPinned: boolean;
  createdAt: string;
  editedAt: string | null;
  author: { id: string; fullName: string } | null;
  editedBy: { id: string; fullName: string } | null;
};

type Draft = { title: string; body: string; isPinned: boolean };

const field =
  "w-full rounded-lg border border-border bg-bg px-3 py-2 text-[13.5px] text-ink outline-none focus:border-accent";
const secondaryButton =
  "rounded-lg border border-border px-3.5 py-2 text-[13px] font-semibold text-ink-soft hover:bg-surface-2";
const linkButton = "text-[11.5px] font-semibold text-muted hover:text-accent";

/** Dluga notatka startuje zwinieta — lista ma sie dac przejrzec. */
const LONG_CHARS = 600;
const LONG_LINES = 8;

/**
 * Notatki zespolu przy zadaniu albo projekcie: ustalenia i kontekst, ktory ma zostac
 * (rozmowa idzie w komentarzach). Dodaje kazdy, kto widzi zadanie lub projekt;
 * zmienia, przypina i usuwa autor albo Administrator — ta sama regula co w API.
 */
export function NotesPanel({
  target,
  notes,
  currentUserId,
  isAdmin,
}: {
  target: DiscussionRef;
  notes: NoteView[];
  currentUserId: string;
  isAdmin: boolean;
}) {
  const router = useRouter();
  const [adding, setAdding] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const onProject = "projectId" in target;

  const canManage = (note: NoteView) => isAdmin || note.author?.id === currentUserId;

  async function send(url: string, method: "POST" | "PATCH" | "DELETE", body?: object) {
    setPending(true);
    setError(null);
    const res = await fetch(url, {
      method,
      headers: body ? { "Content-Type": "application/json" } : undefined,
      body: body ? JSON.stringify(body) : undefined,
    }).catch(() => null);
    setPending(false);
    if (!res) {
      setError("Brak połączenia z serwerem. Spróbuj ponownie.");
      return false;
    }
    if (!res.ok) {
      setError(await readError(res, "Nie udało się zapisać notatki."));
      return false;
    }
    router.refresh();
    return true;
  }

  async function create(draft: Draft) {
    if (await send("/api/team-notes", "POST", { ...target, ...draft })) setAdding(false);
  }

  async function update(note: NoteView, draft: Draft) {
    const patch = {
      ...(draft.title !== (note.title ?? "") ? { title: draft.title } : {}),
      ...(draft.body !== note.body ? { body: draft.body } : {}),
      ...(draft.isPinned !== note.isPinned ? { isPinned: draft.isPinned } : {}),
    };
    if (Object.keys(patch).length === 0) {
      setEditingId(null);
      return;
    }
    if (await send(`/api/team-notes/${note.id}`, "PATCH", patch)) setEditingId(null);
  }

  async function togglePin(note: NoteView) {
    await send(`/api/team-notes/${note.id}`, "PATCH", { isPinned: !note.isPinned });
  }

  async function remove(note: NoteView) {
    const name = note.title ? `„${note.title}”` : "tę notatkę";
    if (!window.confirm(`Usunąć ${name}? Tego nie da się cofnąć.`)) return;
    await send(`/api/team-notes/${note.id}`, "DELETE");
  }

  function toggleExpanded(id: string) {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  return (
    <Card>
      <CardHeader
        title="Notatki"
        subtitle={
          notes.length === 0
            ? "Ustalenia i kontekst, które mają zostać"
            : `${notes.length} ${notesWord(notes.length)} · widzi je cały zespół`
        }
        action={
          !adding && (
            <button
              type="button"
              onClick={() => {
                setAdding(true);
                setEditingId(null);
                setError(null);
              }}
              className="text-[12.5px] font-semibold text-accent hover:underline"
            >
              + Dodaj notatkę
            </button>
          )
        }
      />

      {error && (
        <p role="alert" className="mx-4 mt-3 rounded-lg border border-crit bg-crit-soft px-3 py-2 text-[12.5px] text-crit">
          {error}
        </p>
      )}

      {adding && (
        <div className="border-b border-border p-4">
          <NoteForm
            initial={{ title: "", body: "", isPinned: false }}
            pending={pending}
            submitLabel="Zapisz notatkę"
            onSubmit={create}
            onCancel={() => {
              setAdding(false);
              setError(null);
            }}
          />
        </div>
      )}

      <div className="p-3">
        {notes.length === 0 && !adding ? (
          <EmptyState
            title="Brak notatek"
            hint={
              onProject
                ? "Zapisz ustalenia, decyzje, dostępy albo linki do materiałów projektu."
                : "Zapisz ustalenia, kontekst albo linki potrzebne przy tym zadaniu."
            }
          />
        ) : (
          <ul className="space-y-2">
            {notes.map((note) => {
              if (editingId === note.id) {
                return (
                  <li key={note.id} className="rounded-xl border border-accent bg-surface-2 p-3.5">
                    <NoteForm
                      initial={{ title: note.title ?? "", body: note.body, isPinned: note.isPinned }}
                      pending={pending}
                      submitLabel="Zapisz zmiany"
                      onSubmit={(draft) => update(note, draft)}
                      onCancel={() => {
                        setEditingId(null);
                        setError(null);
                      }}
                    />
                  </li>
                );
              }
              const long =
                note.body.length > LONG_CHARS || note.body.split("\n").length > LONG_LINES;
              const open = expanded.has(note.id);
              return (
                <li
                  key={note.id}
                  className={`border bg-surface-2 px-3.5 py-3 ${note.isPinned ? "border-accent" : "border-border"}`}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      {note.isPinned && (
                        <span className="mb-1 inline-block bg-accent-soft px-1.5 py-px font-mono text-[9.5px] font-bold uppercase tracking-wider text-accent">
                          Przypięta
                        </span>
                      )}
                      {note.title && (
                        <h4 className="break-words font-display text-[14px] font-bold text-ink">
                          {note.title}
                        </h4>
                      )}
                    </div>
                    {canManage(note) && (
                      <div className="flex shrink-0 items-center gap-3">
                        <button
                          type="button"
                          disabled={pending}
                          onClick={() => togglePin(note)}
                          className={linkButton}
                        >
                          {note.isPinned ? "Odepnij" : "Przypnij"}
                        </button>
                        <button
                          type="button"
                          disabled={pending}
                          onClick={() => {
                            setEditingId(note.id);
                            setAdding(false);
                            setError(null);
                          }}
                          className={linkButton}
                        >
                          Edytuj
                        </button>
                        <button
                          type="button"
                          disabled={pending}
                          onClick={() => remove(note)}
                          aria-label={`Usuń notatkę${note.title ? `: ${note.title}` : ""}`}
                          className="text-[11.5px] font-semibold text-muted hover:text-crit"
                        >
                          Usuń
                        </button>
                      </div>
                    )}
                  </div>

                  <p
                    className={`mt-1 whitespace-pre-wrap break-words text-[13.5px] leading-relaxed text-ink-soft ${
                      long && !open ? "line-clamp-6" : ""
                    }`}
                  >
                    {splitLinks(note.body).map((part, i) =>
                      part.href ? (
                        <a
                          key={i}
                          href={part.href}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-accent underline-offset-2 hover:underline"
                        >
                          {part.text}
                        </a>
                      ) : (
                        <span key={i}>{part.text}</span>
                      ),
                    )}
                  </p>
                  {long && (
                    <button
                      type="button"
                      onClick={() => toggleExpanded(note.id)}
                      aria-expanded={open}
                      className="mt-1 text-[12px] font-semibold text-accent hover:underline"
                    >
                      {open ? "Zwiń" : "Pokaż całość"}
                    </button>
                  )}

                  <p className="mt-2 font-mono text-[10.5px] text-muted">
                    {note.author?.fullName ?? "konto usunięte"} · {formatDateTime(note.createdAt)}
                    {note.editedAt && (
                      <>
                        {" · edytowano "}
                        {formatDateTime(note.editedAt)}
                        {note.editedBy && note.editedBy.id !== note.author?.id
                          ? ` (${note.editedBy.fullName})`
                          : ""}
                      </>
                    )}
                  </p>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </Card>
  );
}

function NoteForm({
  initial,
  pending,
  submitLabel,
  onSubmit,
  onCancel,
}: {
  initial: Draft;
  pending: boolean;
  submitLabel: string;
  onSubmit: (draft: Draft) => void;
  onCancel: () => void;
}) {
  const [draft, setDraft] = useState<Draft>(initial);
  const empty = draft.body.trim() === "";

  function submit(e?: React.FormEvent) {
    e?.preventDefault();
    if (empty || pending) return;
    onSubmit({ title: draft.title.trim(), body: draft.body.trim(), isPinned: draft.isPinned });
  }

  return (
    <form
      onSubmit={submit}
      onKeyDown={(e) => {
        if (e.key === "Escape") onCancel();
        // Ctrl/Cmd+Enter zapisuje z kazdego pola formularza.
        if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) submit();
      }}
      className="space-y-2.5"
    >
      <input
        value={draft.title}
        onChange={(e) => setDraft({ ...draft, title: e.target.value })}
        maxLength={160}
        aria-label="Tytuł notatki"
        placeholder="Tytuł (opcjonalnie)"
        className={`${field} font-semibold`}
      />
      <textarea
        value={draft.body}
        onChange={(e) => setDraft({ ...draft, body: e.target.value })}
        rows={6}
        maxLength={20000}
        autoFocus
        aria-label="Treść notatki"
        placeholder="Ustalenia, decyzje, dostępy, linki do materiałów…"
        className={`${field} leading-relaxed`}
      />
      <div className="flex flex-wrap items-center gap-2.5">
        <button
          type="submit"
          disabled={pending || empty}
          className="rounded-lg bg-accent-deep px-4 py-2 text-[13.5px] font-bold text-on-accent hover:opacity-90 disabled:opacity-40"
        >
          {pending ? "Zapisywanie…" : submitLabel}
        </button>
        <button type="button" onClick={onCancel} className={secondaryButton}>
          Anuluj
        </button>
        <label className="ml-auto flex items-center gap-1.5 text-[12.5px] text-ink-soft">
          <input
            type="checkbox"
            checked={draft.isPinned}
            onChange={(e) => setDraft({ ...draft, isPinned: e.target.checked })}
          />
          Przypnij na górze
        </label>
      </div>
    </form>
  );
}
