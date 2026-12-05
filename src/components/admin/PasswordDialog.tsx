"use client";

import { useState } from "react";
import { Dialog, dialogField, dialogLabel, readError } from "@/components/crm/Dialog";
import { formatDateTime } from "@/lib/format";

const MIN_LENGTH = 10;
// Bez znakow latwych do pomylenia przy przepisywaniu (0/O, 1/l/I).
const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789";

function generatePassword(length = 16): string {
  const bytes = new Uint32Array(length);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => ALPHABET[b % ALPHABET.length]).join("");
}

type LinkResult =
  | { sent: true; email: string; expiresAt: string }
  | { sent: false; email: string; expiresAt: string; link: string; reason?: string };

/**
 * Hasla nie da sie "przypomniec" — w bazie jest tylko jego skrot. Administrator ma
 * dwie drogi: wyslac link, ktorym osoba sama ustawi nowe haslo, albo ustawic je recznie.
 */
export function PasswordDialog({
  user,
  emailEnabled,
  onClose,
}: {
  user: { id: string; fullName: string; email: string };
  emailEnabled: boolean;
  onClose: () => void;
}) {
  const [linkPending, setLinkPending] = useState(false);
  const [linkResult, setLinkResult] = useState<LinkResult | null>(null);
  const [linkError, setLinkError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const [password, setPassword] = useState("");
  const [visible, setVisible] = useState(false);
  const [savePending, setSavePending] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saveDone, setSaveDone] = useState(false);

  async function sendLink() {
    setLinkPending(true);
    setLinkError(null);
    setCopied(false);
    const res = await fetch(`/api/admin/users/${user.id}/password-link`, { method: "POST" });
    setLinkPending(false);
    if (!res.ok) {
      setLinkError(await readError(res, "Nie udało się przygotować linku."));
      return;
    }
    setLinkResult((await res.json()) as LinkResult);
  }

  async function copyLink(link: string) {
    await navigator.clipboard.writeText(link).catch(() => undefined);
    setCopied(true);
  }

  async function savePassword(e: React.FormEvent) {
    e.preventDefault();
    setSaveError(null);
    if (password.length < MIN_LENGTH) {
      setSaveError(`Hasło musi mieć co najmniej ${MIN_LENGTH} znaków.`);
      return;
    }
    setSavePending(true);
    const res = await fetch(`/api/admin/users/${user.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ password }),
    });
    setSavePending(false);
    if (!res.ok) {
      setSaveError(await readError(res, "Nie udało się zmienić hasła."));
      return;
    }
    setSaveDone(true);
    // Ewentualny wczesniejszy link przestal dzialac — nie pokazujemy go dalej.
    setLinkResult(null);
  }

  return (
    <Dialog title={`Hasło — ${user.fullName}`} onClose={onClose}>
      <p className="mt-1 font-mono text-[11px] text-muted">{user.email}</p>

      <section className="mt-5 border-t border-border pt-4">
        <h3 className="font-display text-[14.5px] font-bold text-ink">Link do ustawienia hasła</h3>
        <p className="mt-1 text-[12.5px] leading-relaxed text-ink-soft">
          {emailEnabled
            ? "Wyślemy na adres konta link ważny 48 godzin. Dotychczasowe hasło działa, dopóki osoba nie ustawi nowego."
            : "Poczta nie jest skonfigurowana na tym wdrożeniu — przygotujemy link, który przekażesz osobie sam (np. komunikatorem). Działa 48 godzin i tylko raz."}
        </p>

        {linkResult?.sent ? (
          <p className="mt-3 border border-good bg-good-soft px-3 py-2 text-[12.5px] text-good">
            Wysłano na {linkResult.email}. Link działa do {formatDateTime(linkResult.expiresAt)}.
          </p>
        ) : linkResult ? (
          <div className="mt-3">
            {emailEnabled && (
              <p className="mb-2 border border-warn bg-warn-soft px-3 py-2 text-[12.5px] text-warn">
                Poczta nie przyjęła wiadomości — przekaż link osobie sam.
              </p>
            )}
            <div className="flex gap-2">
              <input
                readOnly
                value={linkResult.link}
                onFocus={(e) => e.currentTarget.select()}
                aria-label="Link do ustawienia hasła"
                className={`${dialogField} mt-0 font-mono text-[11.5px]`}
              />
              <button
                type="button"
                onClick={() => copyLink(linkResult.link)}
                className="shrink-0 border border-border px-3 text-[12.5px] font-semibold text-ink hover:bg-surface-2"
              >
                {copied ? "Skopiowano" : "Kopiuj"}
              </button>
            </div>
            <p className="mt-1.5 text-[11.5px] text-muted">
              Ważny do {formatDateTime(linkResult.expiresAt)}. Kto ma ten link, ustawi hasło do konta —
              nie wklejaj go w miejsca, które czytają inni.
            </p>
          </div>
        ) : null}

        {linkError && (
          <p className="mt-3 border border-crit bg-crit-soft px-3 py-2 text-[12.5px] text-crit">{linkError}</p>
        )}

        <button
          type="button"
          onClick={sendLink}
          disabled={linkPending}
          className="mt-3 bg-accent-deep px-4 py-2 text-[13px] font-bold text-on-accent hover:opacity-90 disabled:opacity-50"
        >
          {linkPending
            ? "Przygotowywanie…"
            : linkResult
              ? emailEnabled
                ? "Wyślij ponownie"
                : "Wygeneruj nowy link"
              : emailEnabled
                ? "Wyślij link"
                : "Wygeneruj link"}
        </button>
      </section>

      <section className="mt-5 border-t border-border pt-4">
        <h3 className="font-display text-[14.5px] font-bold text-ink">Ustaw hasło ręcznie</h3>
        <p className="mt-1 text-[12.5px] leading-relaxed text-ink-soft">
          Nowe hasło działa od razu. Wcześniej wysłane linki do ustawienia hasła przestają działać.
        </p>

        {saveDone ? (
          <p className="mt-3 border border-good bg-good-soft px-3 py-2 text-[12.5px] text-good">
            Hasło zmienione. Przekaż je osobie bezpiecznym kanałem — najlepiej innym niż ten, którym
            wysyłasz adres e-mail.
          </p>
        ) : (
          <form onSubmit={savePassword} className="mt-3">
            <label className="block">
              <span className={dialogLabel}>Nowe hasło</span>
              <div className="flex gap-2">
                <input
                  type={visible ? "text" : "password"}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  minLength={MIN_LENGTH}
                  maxLength={128}
                  autoComplete="new-password"
                  className={`${dialogField} font-mono`}
                />
                <button
                  type="button"
                  onClick={() => setVisible((v) => !v)}
                  className="mt-1.5 shrink-0 border border-border px-3 text-[12.5px] font-semibold text-ink hover:bg-surface-2"
                >
                  {visible ? "Ukryj" : "Pokaż"}
                </button>
              </div>
            </label>
            <div className="mt-2 flex items-center justify-between gap-3">
              <button
                type="button"
                onClick={() => {
                  setPassword(generatePassword());
                  setVisible(true);
                }}
                className="text-[12.5px] font-semibold text-accent hover:underline"
              >
                Wygeneruj bezpieczne hasło
              </button>
              <span className="font-mono text-[11px] text-muted">min. {MIN_LENGTH} znaków</span>
            </div>

            {saveError && (
              <p className="mt-3 border border-crit bg-crit-soft px-3 py-2 text-[12.5px] text-crit">{saveError}</p>
            )}

            <button
              type="submit"
              disabled={savePending || password.length === 0}
              className="mt-3 bg-accent-deep px-4 py-2 text-[13px] font-bold text-on-accent hover:opacity-90 disabled:opacity-50"
            >
              {savePending ? "Zapisywanie…" : "Zapisz hasło"}
            </button>
          </form>
        )}
      </section>

      <div className="mt-6 flex justify-end">
        <button
          type="button"
          onClick={onClose}
          className="border border-border px-4 py-2 text-[13px] font-semibold text-ink hover:bg-surface-2"
        >
          Zamknij
        </button>
      </div>
    </Dialog>
  );
}
