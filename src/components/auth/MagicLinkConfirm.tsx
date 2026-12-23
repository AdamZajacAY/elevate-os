"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { signIn } from "next-auth/react";

export function MagicLinkConfirm({ token, email, next }: { token: string; email: string; next: string }) {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Konto z weryfikacja dwuetapowa: link nie wystarcza, potrzebny kod z aplikacji.
  // Zly kod nie zuzywa linku — serwer sprawdza kod przed zuzyciem tokenu.
  const [needsCode, setNeedsCode] = useState(false);
  const [code, setCode] = useState("");
  const [expired, setExpired] = useState(false);

  async function login(e?: React.FormEvent) {
    e?.preventDefault();
    setPending(true);
    setError(null);
    const res = await signIn("magic-link", { token, ...(needsCode ? { code } : {}), redirect: false });
    if (res?.error) {
      setPending(false);
      if (res.code === "2fa_required") {
        setNeedsCode(true);
        return;
      }
      if (res.code === "2fa_invalid") {
        setError("Kod się nie zgadza albo został już użyty. Wpisz aktualny kod z aplikacji.");
        setCode("");
        return;
      }
      setError("Link wygasł albo został już użyty. Poproś o nowy na ekranie logowania.");
      setExpired(true);
      return;
    }
    router.push(next);
    router.refresh();
  }

  const button =
    "mt-5 w-full bg-accent-deep px-4 py-2.5 text-[14px] font-bold text-on-accent transition-opacity hover:opacity-90 disabled:opacity-50";

  return (
    <div className="mt-7 rounded-2xl border border-border bg-surface p-6">
      <p className="text-[13.5px] leading-relaxed text-ink-soft">
        Logujesz się jako <span className="font-semibold text-ink">{email}</span>.
      </p>
      {needsCode && !expired ? (
        <form onSubmit={login}>
          <label className="mt-4 block">
            <span className="font-mono text-[10.5px] uppercase tracking-wider text-muted">
              Kod z aplikacji albo kod zapasowy
            </span>
            <input
              required
              autoFocus
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={11}
              value={code}
              onChange={(e) => setCode(e.target.value)}
              className="mt-1.5 w-full rounded-lg border border-border bg-bg px-3 py-2.5 font-mono text-[14px] tracking-widest text-ink outline-none focus:border-accent"
            />
          </label>
          {error && (
            <p role="alert" className="mt-4 rounded-lg border border-crit bg-crit-soft px-3 py-2 text-[13px] text-crit">
              {error}
            </p>
          )}
          <button type="submit" disabled={pending || code.trim().length < 6} className={button}>
            {pending ? "Sprawdzanie…" : "Potwierdź i zaloguj"}
          </button>
        </form>
      ) : (
        <>
          {error && (
            <p role="alert" className="mt-4 rounded-lg border border-crit bg-crit-soft px-3 py-2 text-[13px] text-crit">
              {error}
            </p>
          )}
          {!expired && (
            <button type="button" onClick={() => login()} disabled={pending} className={button}>
              {pending ? "Logowanie…" : "Zaloguj się"}
            </button>
          )}
        </>
      )}
      {expired && (
        <Link href="/login" className="mt-3 block text-center text-[13px] font-semibold text-accent hover:underline">
          Wróć do logowania
        </Link>
      )}
    </div>
  );
}
