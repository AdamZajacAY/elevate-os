"use client";

import { useEffect, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { signOut } from "next-auth/react";
import { ROLE_LABEL, type Role } from "@/lib/domain";
import { canRead, type ModuleKey } from "@/lib/rbac";
import { ThemeToggle } from "@/components/ThemeToggle";
import { SearchTrigger, openGlobalSearch } from "@/components/GlobalSearch";
import logoWhite from "@/assets/brand/logo-white.png";

type NavItem = { href: string; label: string; module: ModuleKey };

const NAV: { group: string; items: NavItem[] }[] = [
  {
    group: "Praca",
    items: [
      { href: "/dashboard", label: "Pulpit", module: "dashboard" },
      { href: "/projects", label: "Projekty", module: "projects" },
      { href: "/tasks", label: "Zadania", module: "tasks" },
      { href: "/gantt", label: "Harmonogram", module: "gantt" },
      { href: "/notifications", label: "Powiadomienia", module: "dashboard" },
    ],
  },
  {
    group: "Klienci i finanse",
    items: [
      { href: "/crm", label: "CRM", module: "crm" },
      { href: "/kpi", label: "Cele i KPI", module: "kpi" },
      { href: "/finances", label: "Finanse", module: "finances" },
      { href: "/experts", label: "Eksperci", module: "experts" },
    ],
  },
  {
    group: "Ustawienia",
    items: [
      { href: "/improvements", label: "Panel Usprawnień", module: "improvements" },
      { href: "/admin", label: "Administracja", module: "admin" },
    ],
  },
];

type SidebarUser = { fullName: string; role: Role; email: string; theme: string };

function Logo({ className = "" }: { className?: string }) {
  return (
    <Link href="/dashboard" className={`block ${className}`} aria-label="ELEVATE OS — pulpit">
      <Image src={logoWhite} alt="AdviseYou" className="h-[17px] w-auto" priority unoptimized />
      <p className="mt-3 font-display text-[19px] font-bold tracking-tight text-ink">
        ELEVATE <span className="text-accent">OS</span>
      </p>
    </Link>
  );
}

function UnreadBadge({ count }: { count: number }) {
  return (
    <span className="bg-crit px-1.5 py-px font-mono text-[10px] font-bold text-white">{count}</span>
  );
}

/** Grupy linkow i stopka z kontem — te same w menu bocznym i w menu mobilnym. */
function NavContent({ user, unreadCount }: { user: SidebarUser; unreadCount: number }) {
  const pathname = usePathname();
  return (
    <>
      <div className="mt-8 flex-1">
        {NAV.map((group) => {
          const items = group.items.filter((item) => canRead(user.role, item.module));
          if (items.length === 0) return null;
          return (
            <div key={group.group} className="mb-5">
              <p className="mx-3 mb-2 font-mono text-[10px] font-semibold uppercase tracking-[0.12em] text-accent">
                {group.group}
              </p>
              {items.map((item) => {
                const active = pathname === item.href || pathname.startsWith(item.href + "/");
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    aria-current={active ? "page" : undefined}
                    className={`mb-0.5 flex items-center justify-between gap-2 border-l-[3px] px-3 py-1.5 text-[13.5px] transition-colors ${
                      active
                        ? "border-brand bg-accent-soft font-semibold text-ink"
                        : "border-transparent text-ink-soft hover:bg-surface-2 hover:text-ink"
                    }`}
                  >
                    <span>{item.label}</span>
                    {item.href === "/notifications" && unreadCount > 0 && <UnreadBadge count={unreadCount} />}
                  </Link>
                );
              })}
            </div>
          );
        })}
      </div>

      <div className="border-t border-border pt-4">
        <p className="px-3 text-[13px] font-semibold text-ink">{user.fullName}</p>
        <p className="px-3 font-mono text-[10.5px] text-muted">{ROLE_LABEL[user.role]}</p>
        <div className="mt-3 px-3">
          <ThemeToggle theme={user.theme} />
        </div>
        <button
          onClick={() => signOut({ callbackUrl: "/login" })}
          className="mt-2 w-full px-3 py-1.5 text-left text-[13px] text-muted hover:bg-surface-2 hover:text-ink"
        >
          Wyloguj
        </button>
      </div>
    </>
  );
}

/**
 * Pasek na telefonie. Menu boczne jest ukryte ponizej 768 px, a wczesniej nie mialo
 * zamiennika — na telefonie nie dalo sie przejsc do innego modulu ani wylogowac.
 */
function MobileBar({ user, unreadCount }: { user: SidebarUser; unreadCount: number }) {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const [openedAt, setOpenedAt] = useState(pathname);

  // Przejscie na inna strone zamyka menu (porownanie w trakcie renderu, bez efektu).
  if (open && openedAt !== pathname) {
    setOpen(false);
  }

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    window.addEventListener("keydown", onKey);
    // Strona pod spodem nie przewija sie razem z menu.
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = "";
    };
  }, [open]);

  const iconButton = "flex h-9 w-9 items-center justify-center rounded-lg text-ink-soft hover:bg-surface-2 hover:text-ink";

  return (
    <div className="md:hidden">
      <header className="navy-scope sticky top-0 z-40 flex items-center justify-between gap-2 px-4 py-2.5">
        <Link href="/dashboard" className="font-display text-[17px] font-bold tracking-tight text-ink">
          ELEVATE <span className="text-accent">OS</span>
        </Link>
        <div className="flex items-center gap-1">
          <button type="button" onClick={openGlobalSearch} aria-label="Szukaj" className={iconButton}>
            <svg viewBox="0 0 20 20" className="h-[18px] w-[18px]" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden>
              <circle cx="9" cy="9" r="6" />
              <path d="m14 14 4 4" strokeLinecap="round" />
            </svg>
          </button>
          <Link
            href="/notifications"
            aria-label={unreadCount > 0 ? `Powiadomienia, nieprzeczytane: ${unreadCount}` : "Powiadomienia"}
            className={`${iconButton} relative`}
          >
            <svg viewBox="0 0 20 20" className="h-[18px] w-[18px]" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden>
              <path d="M5 8a5 5 0 0 1 10 0v4l1.5 2.5h-13L5 12z" strokeLinejoin="round" />
              <path d="M8 17a2 2 0 0 0 4 0" />
            </svg>
            {unreadCount > 0 && (
              <span className="absolute -right-0.5 -top-0.5">
                <UnreadBadge count={unreadCount} />
              </span>
            )}
          </Link>
          <button
            type="button"
            onClick={() => {
              setOpenedAt(pathname);
              setOpen(true);
            }}
            aria-label="Otwórz menu"
            aria-expanded={open}
            className={iconButton}
          >
            <svg viewBox="0 0 20 20" className="h-[18px] w-[18px]" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden>
              <path d="M3 5h14M3 10h14M3 15h14" strokeLinecap="round" />
            </svg>
          </button>
        </div>
      </header>

      {open && (
        <div className="fixed inset-0 z-50 flex justify-end bg-black/50" onClick={() => setOpen(false)}>
          <nav
            aria-label="Menu"
            className="navy-scope flex h-full w-[280px] max-w-[85vw] flex-col overflow-y-auto px-4 pb-5 pt-5"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between">
              <Logo className="px-3" />
              <button type="button" onClick={() => setOpen(false)} aria-label="Zamknij menu" className={iconButton}>
                <svg viewBox="0 0 20 20" className="h-[18px] w-[18px]" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden>
                  <path d="m5 5 10 10M15 5 5 15" strokeLinecap="round" />
                </svg>
              </button>
            </div>
            <NavContent user={user} unreadCount={unreadCount} />
          </nav>
        </div>
      )}
    </div>
  );
}

export function Sidebar({ user, unreadCount }: { user: SidebarUser; unreadCount: number }) {
  return (
    <>
      {/* Granatowa plaszczyzna w obu motywach — tokeny w srodku dostaja wartosci
          "na granacie" z klasy navy-scope (globals.css). */}
      <nav className="navy-scope sticky top-0 hidden h-screen w-[248px] shrink-0 flex-col overflow-y-auto px-4 pb-5 pt-7 md:flex">
        <Logo className="px-3" />
        <div className="mt-6 px-1">
          <SearchTrigger />
        </div>
        <NavContent user={user} unreadCount={unreadCount} />
      </nav>
      <MobileBar user={user} unreadCount={unreadCount} />
    </>
  );
}
