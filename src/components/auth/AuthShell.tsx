import type { ReactNode } from "react";
import Image from "next/image";
import Link from "next/link";
import { PHASES, PHASE_LABEL, PHASE_DESC } from "@/lib/domain";
import { LEGAL } from "@/lib/legal";
import logoWhite from "@/assets/brand/logo-white.png";

/** Gradacja faz na granacie: od granatu posredniego do jasnego niebieskiego. */
const PHASE_TONE = [
  "bg-[#16295a] text-white",
  "bg-[#1f4fa8] text-white",
  "bg-[#4788f2] text-[#0e1f44]",
  "bg-[#659aeb] text-[#0e1f44]",
];

/**
 * Wspolna rama ekranow bez sesji: logowanie, logowanie linkiem z maila,
 * ustawienie hasla. Po lewej granatowy panel w ukladzie okladki AdviseYou,
 * po prawej tresc danego ekranu.
 */
export function AuthShell({
  label,
  title,
  lead,
  children,
}: {
  label: string;
  title: string;
  lead?: ReactNode;
  children: ReactNode;
}) {
  return (
    <main className="grid min-h-screen grid-cols-1 bg-bg md:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)]">
      {/* Panel w ukladzie okladki z materialow AdviseYou: granat, biale logo,
          tytul z jednym niebieskim wyroznieniem, metadane z niebieska kreska. */}
      <section className="navy-scope flex flex-col px-6 py-7 md:px-14 md:py-12">
        <Image src={logoWhite} alt="AdviseYou" className="h-[22px] w-auto self-start md:h-[28px]" priority unoptimized />

        <div className="my-auto max-w-[520px] pt-8 md:pt-0">
          <p className="font-mono text-[12px] font-bold uppercase tracking-[0.12em] text-accent">
            Platforma operacyjna zespołu
          </p>
          <h1 className="mt-3 font-display text-[34px] font-bold leading-[1.04] tracking-tight text-ink md:mt-4 md:text-[52px]">
            ELEVATE <span className="hl">OS</span>
          </h1>
          <p className="mt-4 hidden text-[16.5px] font-light leading-relaxed text-ink-soft md:block">
            Projekty, finanse operacyjne i relacje z klientami w jednym modelu danych.
          </p>

          <ol className="chevrons mt-9 hidden md:flex" aria-label="Fazy projektu">
            {PHASES.map((phase, i) => (
              <li key={phase} className={`flex h-[58px] flex-col justify-center ${PHASE_TONE[i]}`}>
                <span className="font-display text-[15px] font-bold leading-tight">
                  {PHASE_LABEL[phase]}
                </span>
                <span className="text-[11.5px] leading-tight opacity-80">{PHASE_DESC[phase]}</span>
              </li>
            ))}
          </ol>
        </div>

        <dl className="hidden gap-11 md:flex">
          <div className="border-l-2 border-brand pl-3">
            <dt className="font-mono text-[11px] uppercase tracking-[0.06em] text-muted">Motto</dt>
            <dd className="font-display text-[15px] font-semibold text-ink">Smart Advise. Real Impact.</dd>
          </div>
          <div className="border-l-2 border-brand pl-3">
            <dt className="font-mono text-[11px] uppercase tracking-[0.06em] text-muted">Strona</dt>
            <dd className="font-display text-[15px] font-semibold text-ink">adviseyou.pl</dd>
          </div>
        </dl>
      </section>

      <section className="flex items-center justify-center px-5 py-12">
        <div className="w-full max-w-[400px]">
          <span className="section-label">{label}</span>
          <h2 className="mt-3 font-display text-[28px] font-bold leading-tight tracking-tight text-ink">
            {title}
          </h2>
          {lead && <p className="mt-1.5 text-[13.5px] text-ink-soft">{lead}</p>}
          {children}

          {/* Klauzula informacyjna (art. 13 RODO) — w chwili zbierania danych, czyli przy logowaniu. */}
          <p className="mt-10 border-t border-border pt-4 text-[11.5px] leading-relaxed text-muted">
            Administratorem Twoich danych jest {LEGAL.controllerName}, {LEGAL.controllerAddress}.
            Przetwarzamy je, żeby dać Ci dostęp do platformy i chronić ją przed nadużyciami.
            Prawa, które Ci przysługują, i pozostałe szczegóły opisuje{" "}
            <Link href="/polityka-prywatnosci" className="text-accent hover:underline">
              polityka prywatności
            </Link>
            .
          </p>
        </div>
      </section>
    </main>
  );
}
