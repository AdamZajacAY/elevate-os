/**
 * Strzalka przesuwajaca karte do sasiedniej kolumny tablicy — wspolna dla tablicy
 * zadan i pipeline'u CRM. Dziala tez na telefonie, gdzie przeciaganie nie wchodzi w gre.
 * `targetLabel` = nazwa kolumny docelowej; `null` wylacza strzalke (skrajna kolumna).
 */
export function MoveArrow({
  direction,
  targetLabel,
  onClick,
}: {
  direction: "left" | "right";
  targetLabel: string | null;
  onClick: () => void;
}) {
  const label = `Przesuń ${direction === "left" ? "w lewo" : "w prawo"}${
    targetLabel ? `: ${targetLabel}` : ""
  }`;
  return (
    <button
      type="button"
      disabled={!targetLabel}
      onClick={() => targetLabel && onClick()}
      aria-label={label}
      title={targetLabel ? label : undefined}
      className="flex h-[26px] w-[26px] shrink-0 items-center justify-center border border-border bg-bg text-ink-soft hover:border-accent hover:text-accent disabled:pointer-events-none disabled:opacity-30"
    >
      <svg
        viewBox="0 0 16 16"
        width="12"
        height="12"
        aria-hidden="true"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="square"
      >
        <path d={direction === "left" ? "M10 3 5 8l5 5" : "M6 3l5 5-5 5"} />
      </svg>
    </button>
  );
}
