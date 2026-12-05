"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

const MIN_LENGTH = 10;

const fieldLabel = "font-mono text-[10.5px] uppercase tracking-wider text-muted";
const field =
  "mt-1.5 w-full border border-border bg-bg px-3 py-2.5 text-[14px] text-ink outline-none focus:border-accent";

export function SetPasswordForm({ token, email }: { token: string; email: string }) {
  const router = useRouter();
  const [password, setPassword] = useState("");
  const [repeat, setRepeat] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (password.length < MIN_LENGTH) {
      setError(`Hasło musi mieć co najmniej ${MIN_LENGTH} znaków.`);
      return;
    }
    if (password !== repeat) {
      setError("Hasła nie są takie same.");
      return;
    }

    setPending(true);
    const res = await fetch("/api/auth/password-reset", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ token, password }),
    });
    if (!res.ok) {
      const body = await res.json().catch(() => ({}));
      setError(body.error ?? "Nie udało się ustawić hasła.");
      setPending(false);
      return;
    }
    router.push(`/login?haslo=ustawione&email=${encodeURIComponent(email)}`);
  }

  return (
    <form onSubmit={onSubmit} className="mt-7 rounded-2xl border border-border bg-surface p-6">
      {/* Ukryte pole z adresem pomaga menedzerom hasel zapisac nowe haslo przy wlasciwym koncie. */}
      <input type="email" name="username" autoComplete="username" value={email} readOnly hidden />

      <label className="block">
        <span className={fieldLabel}>Nowe hasło</span>
        <input
          type="password"
          required
          minLength={MIN_LENGTH}
          autoComplete="new-password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          className={field}
        />
      </label>
      <p className="mt-1.5 text-[12px] text-muted">Co najmniej {MIN_LENGTH} znaków.</p>

      <label className="mt-4 block">
        <span className={fieldLabel}>Powtórz hasło</span>
        <input
          type="password"
          required
          autoComplete="new-password"
          value={repeat}
          onChange={(e) => setRepeat(e.target.value)}
          className={field}
        />
      </label>

      {error && (
        <p className="mt-4 border border-crit bg-crit-soft px-3 py-2 text-[13px] text-crit">{error}</p>
      )}

      <button
        type="submit"
        disabled={pending}
        className="mt-5 w-full bg-accent-deep px-4 py-2.5 text-[14px] font-bold text-on-accent transition-opacity hover:opacity-90 disabled:opacity-50"
      >
        {pending ? "Zapisywanie…" : "Ustaw hasło"}
      </button>
    </form>
  );
}
