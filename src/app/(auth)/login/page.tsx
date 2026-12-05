import { Suspense } from "react";
import { LoginForm } from "@/components/LoginForm";
import { AuthShell } from "@/components/auth/AuthShell";
import { googleEnabled, magicLinkEnabled } from "@/lib/auth";

export const metadata = { title: "Logowanie — ELEVATE OS" };
// Przyciski Google i linku z maila zaleza od konfiguracji wdrozenia — czytamy ja
// przy kazdym wejsciu, a nie raz w chwili budowania strony.
export const dynamic = "force-dynamic";

export default function LoginPage() {
  return (
    <AuthShell label="Logowanie" title="Zaloguj się" lead="Dostęp dla zespołu AdviseYou.">
      <Suspense>
        <LoginForm googleEnabled={googleEnabled} magicLinkEnabled={magicLinkEnabled} />
      </Suspense>
    </AuthShell>
  );
}
