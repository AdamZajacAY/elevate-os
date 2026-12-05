import Link from "next/link";
import { AuthShell } from "@/components/auth/AuthShell";
import { MagicLinkConfirm } from "@/components/auth/MagicLinkConfirm";
import { peekAuthToken, safeCallbackPath } from "@/server/services/authTokens";

export const metadata = { title: "Logowanie linkiem — ELEVATE OS" };

type Props = { searchParams: Promise<{ token?: string; next?: string }> };

/**
 * Strona z linku logowania. Samo wejscie niczego nie zuzywa — token zuzywa dopiero
 * przycisk (POST do NextAuth). Skanery poczty otwieraja linki przed czlowiekiem;
 * gdyby logowalo samo otwarcie, link bylby zuzyty, zanim ktos go kliknie.
 */
export default async function MagicLinkPage({ searchParams }: Props) {
  const { token = "", next } = await searchParams;
  const owner = await peekAuthToken(token, "MAGIC_LINK");

  if (!owner) {
    return (
      <AuthShell label="Logowanie" title="Link nie działa">
        <div className="mt-7 rounded-2xl border border-border bg-surface p-6">
          <p className="text-[13.5px] leading-relaxed text-ink-soft">
            Link wygasł, został już użyty albo zastąpił go nowszy. Linki logowania działają
            15 minut i tylko raz.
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
    <AuthShell label="Logowanie" title="Zaloguj się linkiem" lead="Jedno kliknięcie i jesteś w środku.">
      <MagicLinkConfirm token={token} email={owner.email} next={safeCallbackPath(next) ?? "/"} />
    </AuthShell>
  );
}
