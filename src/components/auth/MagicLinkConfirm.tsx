"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { signIn } from "next-auth/react";

export function MagicLinkConfirm({ token, email, next }: { token: string; email: string; next: string }) {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function login() {
    setPending(true);
    setError(null);
    const res = await signIn("magic-link", { token, redirect: false });
    if (res?.error) {
      setError("Link wygasł albo został już użyty. Poproś o nowy na ekranie logowania.");
      setPending(false);
      return;
    }
    router.push(next);
    router.refresh();
  }

  return (
    <div className="mt-7 rounded-2xl border border-border bg-surface p-6">
      <p className="text-[13.5px] leading-relaxed text-ink-soft">
        Logujesz się jako <span className="font-semibold text-ink">{email}</span>.
      </p>
      {error && (
        <p className="mt-4 rounded-lg border border-crit bg-crit-soft px-3 py-2 text-[13px] text-crit">
          {error}
        </p>
      )}
      <button
        type="button"
        onClick={login}
        disabled={pending}
        className="mt-5 w-full bg-accent-deep px-4 py-2.5 text-[14px] font-bold text-on-accent transition-opacity hover:opacity-90 disabled:opacity-50"
      >
        {pending ? "Logowanie…" : "Zaloguj się"}
      </button>
      {error && (
        <Link href="/login" className="mt-3 block text-center text-[13px] font-semibold text-accent hover:underline">
          Wróć do logowania
        </Link>
      )}
    </div>
  );
}
