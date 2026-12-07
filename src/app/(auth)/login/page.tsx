import { Suspense } from "react";
import { LoginForm } from "@/components/LoginForm";
import { AuthShell } from "@/components/auth/AuthShell";
import { googleEnabled, magicLinkEnabled } from "@/lib/auth";

export const metadata = { title: "Logowanie — ELEVATE OS" };
// Przyciski Google i linku z maila zaleza od konfiguracji wdrozenia — czytamy ja
// przy kazdym wejsciu, a nie raz w chwili budowania strony.
export const dynamic = "force-dynamic";

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ sesja?: string }>;
}) {
  const { sesja } = await searchParams;
  return (
    <AuthShell label="Logowanie" title="Zaloguj się" lead="Dostęp dla zespołu AdviseYou.">
      {/* Tu trafia sie z /login/wyloguj: sesja zamknieta zmiana hasla, "wyloguj wszedzie"
          albo wylaczeniem konta. Bez komunikatu wygladalo to jak przypadkowe wyrzucenie. */}
      {sesja === "wygasla" && (
        <p className="mt-5 border-l-2 border-brand bg-surface-2 px-3 py-2 text-[13px] text-ink-soft">
          Sesja została zamknięta — zaloguj się ponownie.
        </p>
      )}
      <Suspense>
        <LoginForm googleEnabled={googleEnabled} magicLinkEnabled={magicLinkEnabled} />
      </Suspense>
    </AuthShell>
  );
}
