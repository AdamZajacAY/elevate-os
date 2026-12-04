"use client";

import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { signOut } from "next-auth/react";
import { ROLE_LABEL, type Role } from "@/lib/domain";
import { canRead, type ModuleKey } from "@/lib/rbac";
import { ThemeToggle } from "@/components/ThemeToggle";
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

export function Sidebar({
  user,
  unreadCount,
}: {
  user: { fullName: string; role: Role; email: string; theme: string };
  unreadCount: number;
}) {
  const pathname = usePathname();

  return (
    // Granatowa plaszczyzna w obu motywach — tokeny w srodku dostaja wartosci
    // "na granacie" z klasy navy-scope (globals.css).
    <nav className="navy-scope sticky top-0 hidden h-screen w-[248px] shrink-0 flex-col overflow-y-auto px-4 pb-5 pt-7 md:flex">
      <Link href="/dashboard" className="block px-3" aria-label="ELEVATE OS — pulpit">
        <Image
          src={logoWhite}
          alt="AdviseYou"
          className="h-[17px] w-auto"
          priority
          unoptimized
        />
        <p className="mt-3 font-display text-[19px] font-bold tracking-tight text-ink">
          ELEVATE <span className="text-accent">OS</span>
        </p>
      </Link>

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
                const active =
                  pathname === item.href || pathname.startsWith(item.href + "/");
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
                    {item.href === "/notifications" && unreadCount > 0 && (
                      <span className="bg-crit px-1.5 py-px font-mono text-[10px] font-bold text-white">
                        {unreadCount}
                      </span>
                    )}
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
    </nav>
  );
}
