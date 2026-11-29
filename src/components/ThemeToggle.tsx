"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";

const OPTIONS = [
  { value: "light", label: "Jasny", icon: "☀" },
  { value: "dark", label: "Ciemny", icon: "☾" },
  { value: "system", label: "Auto", icon: "◐" },
] as const;

/** Stempel motywu na <html> — ta sama regula co ThemeScript: "system" nie stempluje nic. */
function applyTheme(theme: string) {
  const root = document.documentElement;
  if (theme === "system") root.removeAttribute("data-theme");
  else root.setAttribute("data-theme", theme);
}

/**
 * Szybki przelacznik motywu. Zmienia wyglad od razu (bez przeladowania),
 * a wybor zapisuje w preferencjach konta — ten sam zapis co w Panelu
 * Usprawnien, wiec motyw jedzie z uzytkownikiem na kazde urzadzenie.
 * "Auto" idzie za ustawieniem systemu operacyjnego.
 */
export function ThemeToggle({ theme, compact = false }: { theme: string; compact?: boolean }) {
  const router = useRouter();
  const [value, setValue] = useState(theme);
  useEffect(() => setValue(theme), [theme]);

  async function choose(next: string) {
    if (next === value) return;
    const previous = value;
    setValue(next);
    applyTheme(next);

    const res = await fetch("/api/preferences", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ theme: next }),
    });
    if (!res.ok) {
      // Zapis sie nie udal — wracamy, zeby ekran nie udawal zapisanego wyboru.
      setValue(previous);
      applyTheme(previous);
      return;
    }
    router.refresh();
  }

  return (
    <div
      role="radiogroup"
      aria-label="Motyw interfejsu"
      className="inline-flex rounded-lg border border-border bg-surface p-0.5"
    >
      {OPTIONS.map((o) => {
        const active = value === o.value;
        return (
          <button
            key={o.value}
            type="button"
            role="radio"
            aria-checked={active}
            aria-label={o.label}
            title={o.value === "system" ? "Auto — jak w systemie operacyjnym" : o.label}
            onClick={() => choose(o.value)}
            className={`flex items-center gap-1 rounded-[6px] px-2 py-1 text-[12px] font-semibold transition-colors ${
              active ? "bg-accent-soft text-accent" : "text-muted hover:text-ink"
            }`}
          >
            <span aria-hidden className="text-[13px] leading-none">
              {o.icon}
            </span>
            {!compact && <span>{o.label}</span>}
          </button>
        );
      })}
    </div>
  );
}
