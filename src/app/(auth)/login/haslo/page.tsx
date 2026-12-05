import Link from "next/link";
import { AuthShell } from "@/components/auth/AuthShell";
import { SetPasswordForm } from "@/components/auth/SetPasswordForm";
import { peekAuthToken } from "@/server/services/authTokens";

export const metadata = { title: "Nowe hasło — ELEVATE OS" };

type Props = { searchParams: Promise<{ token?: string }> };

/** Strona z linku wystawionego przez administratora — ustawienie nowego hasla. */
export default async function SetPasswordPage({ searchParams }: Props) {
  const { token = "" } = await searchParams;
  const owner = await peekAuthToken(token, "PASSWORD_RESET");

  if (!owner) {
    return (
      <AuthShell label="Hasło" title="Link nie działa">
        <div className="mt-7 rounded-2xl border border-border bg-surface p-6">
          <p className="text-[13.5px] leading-relaxed text-ink-soft">
            Link wygasł, został już użyty albo zastąpił go nowszy. Poproś administratora
            o nowy link do ustawienia hasła.
          </p>
          <Link
            href="/login"
            className="mt-5 block w-full bg-accent-deep px-4 py-2.5 text-center text-[14px] font-bold text-on-accent hover:opacity-90"
          >
            Wróć do logowania
          </Link>
        </div>
      </AuthShell>
    );
  }

  return (
    <AuthShell label="Hasło" title="Ustaw nowe hasło" lead={`Konto ${owner.email}`}>
      <SetPasswordForm token={token} email={owner.email} />
    </AuthShell>
  );
}
