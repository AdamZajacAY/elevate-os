"use client";

import { useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { signIn } from "next-auth/react";
import { safeCallbackPath } from "@/lib/safePath";

const fieldLabel = "font-mono text-[10.5px] uppercase tracking-wider text-muted";
const field =
  "mt-1.5 w-full rounded-lg border border-border bg-bg px-3 py-2.5 text-[14px] text-ink outline-none focus:border-accent";
const primaryButton =
  "w-full rounded-lg bg-accent-deep px-4 py-2.5 text-[14px] font-bold text-on-accent transition-opacity hover:opacity-90 disabled:opacity-50";
const secondaryButton =
  "w-full rounded-lg border border-border px-4 py-2.5 text-[14px] font-semibold text-ink hover:bg-surface-2";

function Divider() {
  return (
    <div className="my-4 flex items-center gap-3">
      <span className="h-px flex-1 bg-border" />
      <span className="font-mono text-[10.5px] uppercase tracking-wider text-muted">albo</span>
      <span className="h-px flex-1 bg-border" />
    </div>
  );
}

export function LoginForm({
  googleEnabled,
  magicLinkEnabled,
}: {
  googleEnabled: boolean;
  magicLinkEnabled: boolean;
}) {
  const router = useRouter();
  const params = useSearchParams();
  // Bez jawnego celu ladujemy w korzeniu, ktory przekierowuje na widok startowy uzytkownika.
  // Cel tylko wewnatrz aplikacji — `?callbackUrl=https://obca.pl` nie moze wyprowadzic
  // swiezo zalogowanej osoby na podrobiona strone.
  const callbackUrl = safeCallbackPath(params.get("callbackUrl")) ?? "/";
  // Powrot ze strony ustawienia hasla: komunikat i podpowiedziany adres.
  const passwordJustSet = params.get("haslo") === "ustawione";

  const [mode, setMode] = useState<"password" | "link">("password");
  const [email, setEmail] = useState(params.get("email") ?? "");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [linkSentTo, setLinkSentTo] = useState<string | null>(null);
  // Drugi krok: konto z weryfikacja dwuetapowa — haslo bylo dobre, potrzebny kod.
  const [needsCode, setNeedsCode] = useState(false);
  const [code, setCode] = useState("");

  async function onPasswordSubmit(e: React.FormEvent) {
    e.preventDefault();
    setPending(true);
    setError(null);

    const res = await signIn("credentials", {
      email,
      password,
      ...(needsCode ? { code } : {}),
      redirect: false,
    });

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
      // Komunikat celowo nie rozroznia zlego hasla od nieistniejacego konta
      // ani od blokady — inaczej byłby wyrocznią, czy dany e-mail istnieje.
      setError("Nieprawidłowy e-mail lub hasło, albo konto jest zablokowane.");
      setNeedsCode(false);
      return;
    }
    router.push(callbackUrl);
    router.refresh();
  }

  async function onLinkSubmit(e: React.FormEvent) {
    e.preventDefault();
    setPending(true);
    setError(null);

    const res = await fetch("/api/auth/magic-link", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email, callbackUrl: callbackUrl === "/" ? undefined : callbackUrl }),
    });
    setPending(false);
    if (!res.ok) {
      const body = await res.json().catch(() => ({}));
      setError(body.error ?? "Nie udało się wysłać linku. Spróbuj za chwilę.");
      return;
    }
    // Ta sama odpowiedz niezaleznie od tego, czy konto istnieje — patrz trasa API.
    setLinkSentTo(email.trim());
  }

  function switchMode(next: "password" | "link") {
    setMode(next);
    setError(null);
    setLinkSentTo(null);
  }

  return (
    <div className="mt-7 rounded-2xl border border-border bg-surface p-6 shadow-card">
      {passwordJustSet && mode === "password" && (
        <p className="mb-4 rounded-lg border border-good bg-good-soft px-3 py-2 text-[13px] text-good">
          Nowe hasło jest ustawione. Zaloguj się nim.
        </p>
      )}

      {mode === "password" && needsCode ? (
        <form onSubmit={onPasswordSubmit}>
          <p className="font-display text-[16px] font-bold text-ink">Weryfikacja dwuetapowa</p>
          <p className="mt-1.5 text-[13px] leading-relaxed text-ink-soft">
            Wpisz 6-cyfrowy kod z aplikacji uwierzytelniającej. Bez telefonu użyj jednego z kodów
            zapasowych.
          </p>
          <label className="mt-4 block">
            <span className={fieldLabel}>Kod z aplikacji</span>
            <input
              required
              autoFocus
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={11}
              value={code}
              onChange={(e) => setCode(e.target.value)}
              className={`${field} font-mono tracking-widest`}
            />
          </label>

          {error && (
            <p role="alert" className="mt-4 rounded-lg border border-crit bg-crit-soft px-3 py-2 text-[13px] text-crit">
              {error}
            </p>
          )}

          <button type="submit" disabled={pending || code.trim().length < 6} className={`mt-5 ${primaryButton}`}>
            {pending ? "Sprawdzanie…" : "Potwierdź"}
          </button>
          <button
            type="button"
            onClick={() => {
              setNeedsCode(false);
              setCode("");
              setError(null);
            }}
            className="mt-3 w-full text-center text-[12.5px] text-muted hover:text-ink"
          >
            Wróć do hasła
          </button>
        </form>
      ) : mode === "password" ? (
        <form onSubmit={onPasswordSubmit}>
          <label className="block">
            <span className={fieldLabel}>E-mail</span>
            <input
              type="email"
              required
              autoComplete="username"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className={field}
            />
          </label>

          <label className="mt-4 block">
            <span className={fieldLabel}>Hasło</span>
            <input
              type="password"
              required
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className={field}
            />
          </label>

          {error && (
            <p className="mt-4 rounded-lg border border-crit bg-crit-soft px-3 py-2 text-[13px] text-crit">
              {error}
            </p>
          )}

          <button type="submit" disabled={pending} className={`mt-5 ${primaryButton}`}>
            {pending ? "Logowanie…" : "Zaloguj się"}
          </button>
        </form>
      ) : linkSentTo ? (
        <div role="status">
          <p className="font-display text-[16px] font-bold text-ink">Sprawdź skrzynkę</p>
          <p className="mt-2 text-[13.5px] leading-relaxed text-ink-soft">
            Jeśli konto <span className="font-semibold text-ink">{linkSentTo}</span> istnieje
            i jest aktywne, wysłaliśmy na nie link do logowania. Link działa 15 minut i tylko raz.
          </p>
          <button
            type="button"
            onClick={() => setLinkSentTo(null)}
            className="mt-4 text-[13px] font-semibold text-accent hover:underline"
          >
            Nie doszedł? Wyślij ponownie
          </button>
        </div>
      ) : (
        <form onSubmit={onLinkSubmit}>
          <p className="mb-4 text-[13px] leading-relaxed text-ink-soft">
            Podaj adres konta — wyślemy link, który zaloguje Cię bez hasła.
          </p>
          <label className="block">
            <span className={fieldLabel}>E-mail</span>
            <input
              type="email"
              required
              autoComplete="username"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className={field}
            />
          </label>

          {error && (
            <p className="mt-4 rounded-lg border border-crit bg-crit-soft px-3 py-2 text-[13px] text-crit">
              {error}
            </p>
          )}

          <button type="submit" disabled={pending} className={`mt-5 ${primaryButton}`}>
            {pending ? "Wysyłanie…" : "Wyślij link do logowania"}
          </button>
        </form>
      )}

      {(magicLinkEnabled || googleEnabled) && <Divider />}

      <div className="space-y-2">
        {magicLinkEnabled &&
          (mode === "password" ? (
            <button type="button" onClick={() => switchMode("link")} className={secondaryButton}>
              Zaloguj linkiem z e-maila
            </button>
          ) : (
            <button type="button" onClick={() => switchMode("password")} className={secondaryButton}>
              Zaloguj hasłem
            </button>
          ))}

        {googleEnabled && (
          <button
            type="button"
            onClick={() => signIn("google", { callbackUrl })}
            className={secondaryButton}
          >
            Zaloguj przez Google
          </button>
        )}
      </div>

      {(magicLinkEnabled || googleEnabled) && (
        <p className="mt-2.5 text-center text-[11.5px] text-muted">
          Zalogujesz się tylko na konto, które już istnieje w systemie.
        </p>
      )}

      {!magicLinkEnabled && mode === "password" && (
        <p className="mt-4 text-center text-[11.5px] text-muted">
          Nie pamiętasz hasła? Administrator wyśle Ci link do ustawienia nowego.
        </p>
      )}
    </div>
  );
}
