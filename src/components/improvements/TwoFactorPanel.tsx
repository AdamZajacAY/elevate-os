"use client";

import { useEffect, useMemo, useState } from "react";
import { Card, CardHeader } from "@/components/ui/Card";
import { Pill } from "@/components/ui/Pill";
import { readError } from "@/components/crm/Dialog";
import { formatDate } from "@/lib/format";
import { encodeQr, qrSvgPath } from "@/lib/qr";

type Status = { enabled: boolean; enabledAt: string | null; recoveryCodesLeft: number };
type Setup = { secret: string; uri: string };

const button =
  "rounded-lg border border-border bg-bg px-3.5 py-1.5 text-[12.5px] font-semibold text-ink hover:border-accent hover:text-accent disabled:opacity-50";
const primary =
  "rounded-lg bg-accent-deep px-3.5 py-1.5 text-[12.5px] font-bold text-on-accent hover:opacity-90 disabled:opacity-50";
const codeInput =
  "w-36 rounded-lg border border-border bg-bg px-3 py-1.5 font-mono text-[14px] tracking-widest text-ink outline-none focus:border-accent";

/** Klucz w grupach po 4 znaki — latwiej przepisac recznie do aplikacji. */
function groupKey(secret: string): string {
  return secret.match(/.{1,4}/g)?.join(" ") ?? secret;
}

function QrCode({ text }: { text: string }) {
  const { path, size } = useMemo(() => qrSvgPath(encodeQr(text)), [text]);
  return (
    <svg
      viewBox={`0 0 ${size} ${size}`}
      role="img"
      aria-label="Kod QR do zeskanowania w aplikacji uwierzytelniającej"
      className="h-44 w-44 shrink-0 bg-white"
      shapeRendering="crispEdges"
    >
      <path d={path} fill="#000" />
    </svg>
  );
}

function RecoveryCodes({ codes, onDone }: { codes: string[]; onDone: () => void }) {
  const text = `ELEVATE OS — kody zapasowe weryfikacji dwuetapowej\nKażdy kod działa jeden raz.\n\n${codes.join("\n")}\n`;

  function download() {
    const url = URL.createObjectURL(new Blob([text], { type: "text/plain;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = "elevate-os-kody-zapasowe.txt";
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="rounded-lg border border-warn bg-warn-soft p-4">
      <p className="font-semibold text-ink">Zapisz kody zapasowe — pokazujemy je tylko teraz</p>
      <p className="mt-1 text-[12px] text-ink-soft">
        Gdy zgubisz telefon, każdy z tych kodów zaloguje Cię jeden raz zamiast kodu z aplikacji.
        Trzymaj je poza komputerem, np. w menedżerze haseł.
      </p>
      <ul className="mt-3 grid grid-cols-2 gap-x-6 gap-y-1 font-mono text-[13.5px] text-ink sm:grid-cols-4" aria-label="Kody zapasowe">
        {codes.map((c) => (
          <li key={c}>{c}</li>
        ))}
      </ul>
      <div className="mt-3 flex flex-wrap gap-2">
        <button onClick={download} className={button}>
          Pobierz jako plik
        </button>
        <button onClick={() => navigator.clipboard?.writeText(text)} className={button}>
          Kopiuj
        </button>
        <button onClick={onDone} className={primary}>
          Zapisałem kody
        </button>
      </div>
    </div>
  );
}

/**
 * Weryfikacja dwuetapowa wlasnego konta: kod z aplikacji przy logowaniu haslem
 * albo linkiem z e-maila. Wlaczenie wymaga potwierdzenia pierwszym kodem,
 * wylaczenie i nowe kody zapasowe — aktualnym kodem.
 */
export function TwoFactorPanel() {
  const [status, setStatus] = useState<Status | null>(null);
  const [setup, setSetup] = useState<Setup | null>(null);
  const [recovery, setRecovery] = useState<string[] | null>(null);
  const [action, setAction] = useState<null | "disable" | "regenerate">(null);
  const [code, setCode] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function load() {
    const res = await fetch("/api/account/two-factor");
    if (res.ok) setStatus(await res.json());
  }

  useEffect(() => {
    load();
  }, []);

  async function call(method: "POST" | "DELETE", body: Record<string, unknown>) {
    setPending(true);
    setError(null);
    const res = await fetch("/api/account/two-factor", {
      method,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    setPending(false);
    if (!res.ok) {
      setError(await readError(res, "Nie udało się zapisać zmiany."));
      return null;
    }
    return res.json();
  }

  async function start() {
    const data = await call("POST", { action: "start" });
    if (data) {
      setSetup(data);
      setCode("");
    }
  }

  async function confirm(e: React.FormEvent) {
    e.preventDefault();
    const data = await call("POST", { action: "confirm", code });
    if (data) {
      setSetup(null);
      setCode("");
      setRecovery(data.recoveryCodes);
      load();
    }
  }

  async function submitAction(e: React.FormEvent) {
    e.preventDefault();
    if (action === "disable") {
      const data = await call("DELETE", { code });
      if (data) {
        setAction(null);
        setCode("");
        load();
      }
    } else if (action === "regenerate") {
      const data = await call("POST", { action: "recovery-codes", code });
      if (data) {
        setAction(null);
        setCode("");
        setRecovery(data.recoveryCodes);
        load();
      }
    }
  }

  const subtitle = status?.enabled
    ? "Logowanie wymaga kodu z telefonu"
    : "Drugi składnik logowania — kod z aplikacji na telefonie";

  return (
    <Card>
      <CardHeader
        title="Weryfikacja dwuetapowa"
        subtitle={subtitle}
        action={
          status ? (
            <Pill tone={status.enabled ? "good" : "warn"}>{status.enabled ? "włączona" : "wyłączona"}</Pill>
          ) : undefined
        }
      />
      <div className="space-y-4 p-5 text-[13px] text-ink-soft">
        {!status && <p className="text-muted">Wczytywanie…</p>}

        {recovery && <RecoveryCodes codes={recovery} onDone={() => setRecovery(null)} />}

        {status && !status.enabled && !setup && (
          <div>
            <p>
              Po włączeniu logowanie hasłem albo linkiem z e-maila wymaga dodatkowo 6-cyfrowego kodu
              z aplikacji (Google Authenticator, Microsoft Authenticator, 1Password, Bitwarden).
              Przejęte hasło przestaje wystarczać do wejścia na konto.
            </p>
            <button onClick={start} disabled={pending} className={`mt-3 ${primary}`}>
              {pending ? "Przygotowuję…" : "Włącz weryfikację dwuetapową"}
            </button>
          </div>
        )}

        {setup && (
          <form onSubmit={confirm} className="space-y-3">
            <p className="font-semibold text-ink">1. Zeskanuj kod w aplikacji uwierzytelniającej</p>
            <div className="flex flex-wrap items-start gap-4">
              <QrCode text={setup.uri} />
              <div className="min-w-0 flex-1 space-y-2 text-[12.5px]">
                <p>Nie możesz zeskanować? Wpisz w aplikacji klucz ręcznie (typ: oparty na czasie):</p>
                <p className="break-all font-mono text-[13.5px] text-ink" aria-label="Klucz do wpisania ręcznie">
                  {groupKey(setup.secret)}
                </p>
                <p>
                  Na telefonie:{" "}
                  <a href={setup.uri} className="text-accent hover:underline">
                    otwórz w aplikacji
                  </a>
                  .
                </p>
              </div>
            </div>
            <p className="font-semibold text-ink">2. Wpisz kod, który pokazuje aplikacja</p>
            <div className="flex flex-wrap items-center gap-2">
              <input
                value={code}
                onChange={(e) => setCode(e.target.value)}
                inputMode="numeric"
                autoComplete="one-time-code"
                maxLength={7}
                placeholder="123456"
                aria-label="Kod z aplikacji"
                className={codeInput}
                autoFocus
              />
              <button type="submit" disabled={pending || code.trim().length < 6} className={primary}>
                {pending ? "Sprawdzam…" : "Potwierdź i włącz"}
              </button>
              <button
                type="button"
                onClick={() => {
                  setSetup(null);
                  setError(null);
                }}
                className="px-2 py-1.5 text-[12.5px] text-muted hover:text-ink"
              >
                Anuluj
              </button>
            </div>
          </form>
        )}

        {status?.enabled && !recovery && (
          <div className="space-y-3">
            <p>
              Włączona {status.enabledAt ? formatDate(status.enabledAt) : ""}. Kody zapasowe:{" "}
              <span className={status.recoveryCodesLeft <= 2 ? "font-semibold text-crit" : "font-semibold text-ink"}>
                {status.recoveryCodesLeft} z 8
              </span>
              {status.recoveryCodesLeft <= 2 && " — wygeneruj nowe"}.
            </p>
            {action ? (
              <form onSubmit={submitAction} className="flex flex-wrap items-center gap-2">
                <span className="text-[12.5px] text-ink">
                  {action === "disable" ? "Podaj aktualny kod, żeby wyłączyć:" : "Podaj aktualny kod, żeby wygenerować nowe kody:"}
                </span>
                <input
                  value={code}
                  onChange={(e) => setCode(e.target.value)}
                  autoComplete="one-time-code"
                  maxLength={11}
                  placeholder="kod"
                  aria-label="Aktualny kod z aplikacji albo kod zapasowy"
                  className={codeInput}
                  autoFocus
                />
                <button type="submit" disabled={pending || code.trim().length < 6} className={button}>
                  {pending ? "Sprawdzam…" : action === "disable" ? "Wyłącz" : "Generuj"}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setAction(null);
                    setCode("");
                    setError(null);
                  }}
                  className="px-2 py-1.5 text-[12.5px] text-muted hover:text-ink"
                >
                  Anuluj
                </button>
              </form>
            ) : (
              <div className="flex flex-wrap gap-2">
                <button onClick={() => setAction("regenerate")} className={button}>
                  Nowe kody zapasowe
                </button>
                <button onClick={() => setAction("disable")} className={button}>
                  Wyłącz weryfikację
                </button>
              </div>
            )}
            <p className="text-[12px] text-muted">
              Zgubiony telefon i brak kodów zapasowych — Administrator może zresetować weryfikację
              w panelu kont. Logowanie przez Google nie pyta o kod: drugi składnik zapewnia wtedy
              Twoje konto Google.
            </p>
          </div>
        )}

        {error && (
          <p role="alert" className="text-[12.5px] text-crit">
            {error}
          </p>
        )}
      </div>
    </Card>
  );
}
