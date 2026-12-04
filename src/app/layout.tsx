import type { Metadata } from "next";
import localFont from "next/font/local";
import "./globals.css";

// Fonty identyfikacji AdviseYou: Space Grotesk na tytuly, etykiety i liczby,
// Outfit na tekst. Pliki zmienne (woff2) leza w repo z licencja OFL obok —
// next/font/google potrafil w buildzie dostac od Google adresy bez rozszerzenia
// i wywracal kompilacje, wiec build nie zalezy od sieci.
const spaceGrotesk = localFont({
  src: "../assets/fonts/SpaceGrotesk.woff2",
  weight: "300 700",
  variable: "--font-sg",
  display: "swap",
});

const outfit = localFont({
  src: "../assets/fonts/Outfit.woff2",
  weight: "100 900",
  variable: "--font-of",
  display: "swap",
});

export const metadata: Metadata = {
  title: "ELEVATE OS — AdviseYou",
  description:
    "Platforma pracy projektowej, finansow operacyjnych i relacji z klientami zespolu doradczego AdviseYou.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="pl" className={`${spaceGrotesk.variable} ${outfit.variable}`} suppressHydrationWarning>
      <body>{children}</body>
    </html>
  );
}
