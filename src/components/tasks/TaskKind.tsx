import { TASK_KINDS, TASK_KIND_LABEL, labelOf } from "@/lib/domain";

/**
 * Rodzaj pozycji: zadanie, spotkanie, call. Ikona zawsze idzie z tekstem
 * (etykieta albo aria-label) — sam ksztalt nie niesie znaczenia.
 */
export function TaskKindIcon({
  kind,
  className = "h-3.5 w-3.5",
}: {
  kind: string;
  className?: string;
}) {
  const common = {
    viewBox: "0 0 16 16",
    fill: "none",
    stroke: "currentColor",
    strokeWidth: 1.6,
    strokeLinecap: "round" as const,
    strokeLinejoin: "round" as const,
    "aria-hidden": true,
    className: `shrink-0 ${className}`,
  };
  if (kind === "MEETING") {
    return (
      <svg {...common}>
        <rect x="2" y="3" width="12" height="11" rx="2" />
        <path d="M2 6.5h12M5.5 1.5v3M10.5 1.5v3" />
      </svg>
    );
  }
  if (kind === "CALL") {
    return (
      <svg {...common}>
        <path d="M5.3 2.5H3.6a1 1 0 0 0-1 1.1c.5 5.2 4.6 9.3 9.8 9.8a1 1 0 0 0 1.1-1v-1.7a1 1 0 0 0-.7-.9l-2-.7a1 1 0 0 0-1 .3l-.8.8A7.6 7.6 0 0 1 5.3 6.5l.8-.8a1 1 0 0 0 .3-1l-.7-2a1 1 0 0 0-.4-.2Z" />
      </svg>
    );
  }
  return (
    <svg {...common}>
      <rect x="2.5" y="2.5" width="11" height="11" rx="2.5" />
      <path d="m5.5 8.2 1.8 1.8 3.4-3.6" />
    </svg>
  );
}

/** Etykieta przy tytule — tylko dla spotkania i callu; zwykle zadanie jej nie potrzebuje. */
export function TaskKindTag({ kind }: { kind: string }) {
  if (kind !== "MEETING" && kind !== "CALL") return null;
  return (
    <span className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap bg-accent-soft px-2 py-px text-[10.5px] font-semibold text-accent">
      <TaskKindIcon kind={kind} className="h-3 w-3" />
      {labelOf(TASK_KIND_LABEL, kind)}
    </span>
  );
}

/** Przelacznik rodzaju w oknach dodawania i edycji. */
export function TaskKindPicker({
  value,
  onChange,
}: {
  value: string;
  onChange: (kind: string) => void;
}) {
  return (
    <div
      role="radiogroup"
      aria-label="Rodzaj"
      className="flex rounded-lg border border-border bg-bg p-0.5"
    >
      {TASK_KINDS.map((k) => {
        const active = value === k;
        return (
          <button
            key={k}
            type="button"
            role="radio"
            aria-checked={active}
            onClick={() => onChange(k)}
            className={`flex flex-1 items-center justify-center gap-1.5 px-3 py-1.5 text-[13px] font-semibold transition-colors ${
              active ? "bg-accent-soft text-accent" : "text-muted hover:text-ink"
            }`}
          >
            <TaskKindIcon kind={k} />
            {TASK_KIND_LABEL[k]}
          </button>
        );
      })}
    </div>
  );
}

/** Znacznik wystapienia serii: "↻ co tydzień w pn". Pelny opis reguly w podpowiedzi. */
export function RecurringTag({ label }: { label: string | null | undefined }) {
  if (!label) return null;
  return (
    <span
      title={`Powtarza się: ${label}`}
      className="inline-flex min-w-0 max-w-full items-center gap-1 whitespace-nowrap bg-surface-2 px-2 py-px text-[10.5px] font-semibold text-ink-soft"
    >
      <span aria-hidden>↻</span>
      <span className="sr-only">Powtarza się:</span>
      <span className="truncate">{label}</span>
    </span>
  );
}
