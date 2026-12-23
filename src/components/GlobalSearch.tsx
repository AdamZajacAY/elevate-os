"use client";

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { useRouter } from "next/navigation";

type Item = { id: string; href: string; title: string; subtitle: string | null };
type Group = { kind: string; label: string; items: Item[] };

/** Zdarzenie otwierajace wyszukiwarke — przyciski w menu i na pasku mobilnym. */
const OPEN_EVENT = "elevate:search";

export function openGlobalSearch() {
  window.dispatchEvent(new Event(OPEN_EVENT));
}

/** Przycisk w menu bocznym, wygladajacy jak pole wyszukiwania. */
const noSubscribe = () => () => {};

export function SearchTrigger() {
  // Na serwerze "Ctrl K", w przegladarce na Macu "⌘K" — bez niezgodnosci hydratacji.
  const mac = useSyncExternalStore(
    noSubscribe,
    () => /Mac|iPhone|iPad/.test(navigator.platform),
    () => false,
  );
  return (
    <button
      type="button"
      onClick={openGlobalSearch}
      className="flex w-full items-center justify-between gap-2 rounded-lg border border-border bg-surface px-3 py-1.5 text-left text-[13px] text-muted hover:border-accent hover:text-ink"
    >
      <span>Szukaj…</span>
      <kbd className="font-mono text-[10.5px]">{mac ? "⌘K" : "Ctrl K"}</kbd>
    </button>
  );
}

/**
 * Wyszukiwarka globalna: projekty, zadania, klienci, osoby kontaktowe, szanse i eksperci
 * w jednym oknie (Ctrl+K / ⌘K). Montowana raz w ukladzie strony.
 */
export function GlobalSearch() {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const [groups, setGroups] = useState<Group[]>([]);
  const [loading, setLoading] = useState(false);
  const [active, setActive] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const returnFocus = useRef<HTMLElement | null>(null);

  const flat = groups.flatMap((g) => g.items);

  const show = useCallback(() => {
    returnFocus.current = document.activeElement as HTMLElement | null;
    setOpen(true);
  }, []);

  const close = useCallback(() => {
    setOpen(false);
    setQ("");
    setGroups([]);
    setActive(0);
    returnFocus.current?.focus?.();
  }, []);

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        show();
      }
    }
    window.addEventListener("keydown", onKey);
    window.addEventListener(OPEN_EVENT, show);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener(OPEN_EVENT, show);
    };
  }, [show]);

  useEffect(() => {
    if (open) inputRef.current?.focus();
  }, [open]);

  // Zapytanie z opoznieniem; nieaktualne odpowiedzi sa przerywane.
  useEffect(() => {
    const term = q.trim();
    if (term.length < 2) {
      setGroups([]);
      setLoading(false);
      return;
    }
    const ctrl = new AbortController();
    setLoading(true);
    const timer = setTimeout(async () => {
      try {
        const res = await fetch(`/api/search?q=${encodeURIComponent(term)}`, { signal: ctrl.signal });
        if (!res.ok) throw new Error(String(res.status));
        const data = await res.json();
        setGroups(data.groups);
        setActive(0);
      } catch (err) {
        if ((err as Error).name !== "AbortError") setGroups([]);
      } finally {
        if (!ctrl.signal.aborted) setLoading(false);
      }
    }, 200);
    return () => {
      clearTimeout(timer);
      ctrl.abort();
    };
  }, [q]);

  function go(item: Item) {
    close();
    router.push(item.href);
  }

  function onInputKey(e: React.KeyboardEvent) {
    if (e.key === "Escape") {
      e.preventDefault();
      close();
    } else if (e.key === "ArrowDown") {
      e.preventDefault();
      setActive((i) => (flat.length ? (i + 1) % flat.length : 0));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActive((i) => (flat.length ? (i - 1 + flat.length) % flat.length : 0));
    } else if (e.key === "Enter" && flat[active]) {
      e.preventDefault();
      go(flat[active]);
    }
  }

  if (!open) return null;

  const term = q.trim();
  let index = -1;

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center bg-black/40 px-4 pt-[10vh]" onMouseDown={close}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Wyszukiwarka"
        className="w-full max-w-xl overflow-hidden rounded-xl border border-border bg-surface shadow-card"
        onMouseDown={(e) => e.stopPropagation()}
      >
        <input
          ref={inputRef}
          value={q}
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={onInputKey}
          role="combobox"
          aria-expanded={flat.length > 0}
          aria-controls="wyniki-wyszukiwania"
          aria-activedescendant={flat[active] ? `wynik-${active}` : undefined}
          aria-label="Szukaj w ELEVATE OS"
          placeholder="Projekt, zadanie, klient, osoba, szansa…"
          maxLength={100}
          className="w-full border-b border-border bg-transparent px-4 py-3.5 text-[15px] text-ink outline-none placeholder:text-muted"
        />
        <div id="wyniki-wyszukiwania" role="listbox" aria-label="Wyniki" className="max-h-[60vh] overflow-y-auto py-1">
          {term.length < 2 && (
            <p className="px-4 py-3 text-[13px] text-muted">Wpisz co najmniej 2 znaki — kod (PRJ-0001, ZAD-0012), nazwę, NIP albo nazwisko.</p>
          )}
          {term.length >= 2 && !loading && groups.length === 0 && (
            <p className="px-4 py-3 text-[13px] text-muted">Nic nie znaleziono dla „{term}”.</p>
          )}
          {groups.map((g) => (
            <div key={g.kind} role="group" aria-label={g.label} className="py-1">
              <p className="px-4 pb-1 pt-2 font-mono text-[10px] font-semibold uppercase tracking-[0.12em] text-accent">{g.label}</p>
              {g.items.map((item) => {
                index += 1;
                const i = index;
                return (
                  <div
                    key={`${g.kind}-${item.id}`}
                    id={`wynik-${i}`}
                    role="option"
                    aria-selected={i === active}
                    onMouseEnter={() => setActive(i)}
                    onClick={() => go(item)}
                    className={`cursor-pointer px-4 py-1.5 ${i === active ? "bg-accent-soft" : ""}`}
                  >
                    <p className="truncate text-[13.5px] font-medium text-ink">{item.title}</p>
                    {item.subtitle && <p className="truncate text-[11.5px] text-muted">{item.subtitle}</p>}
                  </div>
                );
              })}
            </div>
          ))}
        </div>
        <p className="border-t border-border px-4 py-2 font-mono text-[10.5px] text-muted">
          ↑ ↓ wybór · Enter otwiera · Esc zamyka
        </p>
      </div>
    </div>
  );
}
