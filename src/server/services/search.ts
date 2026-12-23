import { prisma } from "@/lib/prisma";
import type { Role } from "@/lib/domain";
import {
  canRead,
  clientScopeWhere,
  opportunityScopeWhere,
  projectScopeWhere,
  taskScopeWhere,
} from "@/lib/rbac";

/**
 * Wyszukiwarka globalna (Ctrl+K). Kazdy rodzaj wynikow przechodzi przez ten sam
 * zakres co listy w aplikacji — konsultant nie znajdzie projektu, klienta ani
 * zadania, ktorego nie zobaczylby w module. Zadnych pol finansowych w wynikach.
 */

export type SearchItem = { id: string; href: string; title: string; subtitle: string | null };
export type SearchGroup = { kind: string; label: string; items: SearchItem[] };

export const SEARCH_MIN_LENGTH = 2;
const PER_GROUP = 6;

export async function globalSearch(role: Role, userId: string, rawQuery: string): Promise<SearchGroup[]> {
  const q = rawQuery.trim().slice(0, 100);
  if (q.length < SEARCH_MIN_LENGTH) return [];
  const term = { contains: q, mode: "insensitive" as const };
  const digits = q.replace(/\D/g, "");

  const crm = canRead(role, "crm");
  const [projects, tasks, clients, contacts, opportunities, experts] = await Promise.all([
    canRead(role, "projects")
      ? prisma.project.findMany({
          where: {
            AND: [projectScopeWhere(role, userId), { OR: [{ code: term }, { name: term }, { client: { name: term } }] }],
          },
          select: { id: true, code: true, name: true, client: { select: { name: true } } },
          orderBy: { updatedAt: "desc" },
          take: PER_GROUP,
        })
      : [],
    canRead(role, "tasks")
      ? prisma.task.findMany({
          where: { AND: [taskScopeWhere(role, userId), { OR: [{ code: term }, { title: term }] }] },
          select: {
            id: true,
            code: true,
            title: true,
            project: { select: { code: true } },
            client: { select: { name: true } },
          },
          orderBy: { updatedAt: "desc" },
          take: PER_GROUP,
        })
      : [],
    crm
      ? prisma.client.findMany({
          where: {
            AND: [
              clientScopeWhere(role, userId),
              { anonymizedAt: null },
              { OR: [{ name: term }, ...(digits.length >= 3 ? [{ nip: { contains: digits } }] : [])] },
            ],
          },
          select: { id: true, name: true, nip: true },
          orderBy: { name: "asc" },
          take: PER_GROUP,
        })
      : [],
    crm
      ? prisma.clientContact.findMany({
          where: {
            anonymizedAt: null,
            client: clientScopeWhere(role, userId),
            OR: [{ fullName: term }, { email: term }],
          },
          select: { id: true, fullName: true, email: true, clientId: true, client: { select: { name: true } } },
          orderBy: { fullName: "asc" },
          take: PER_GROUP,
        })
      : [],
    crm
      ? prisma.opportunity.findMany({
          where: {
            AND: [opportunityScopeWhere(role, userId), { OR: [{ title: term }, { client: { name: term } }] }],
          },
          select: { id: true, title: true, clientId: true, client: { select: { name: true } } },
          orderBy: { updatedAt: "desc" },
          take: PER_GROUP,
        })
      : [],
    canRead(role, "experts")
      ? prisma.externalExpert.findMany({
          where: {
            anonymizedAt: null,
            OR: [{ fullName: term }, { specialty: term }, { company: term }],
          },
          select: { id: true, fullName: true, specialty: true, isActive: true },
          orderBy: { fullName: "asc" },
          take: PER_GROUP,
        })
      : [],
  ]);

  const groups: SearchGroup[] = [
    {
      kind: "projects",
      label: "Projekty",
      items: projects.map((p) => ({ id: p.id, href: `/projects/${p.id}`, title: `${p.code} · ${p.name}`, subtitle: p.client.name })),
    },
    {
      kind: "tasks",
      label: "Zadania",
      items: tasks.map((t) => ({
        id: t.id,
        href: `/tasks/${t.id}`,
        title: `${t.code} · ${t.title}`,
        subtitle: t.project?.code ?? t.client?.name ?? null,
      })),
    },
    {
      kind: "clients",
      label: "Klienci",
      items: clients.map((c) => ({ id: c.id, href: `/crm/clients/${c.id}`, title: c.name, subtitle: c.nip ? `NIP ${c.nip}` : null })),
    },
    {
      kind: "contacts",
      label: "Osoby kontaktowe",
      items: contacts.map((c) => ({
        id: c.id,
        href: `/crm/clients/${c.clientId}`,
        title: c.fullName,
        subtitle: [c.client.name, c.email].filter(Boolean).join(" · "),
      })),
    },
    {
      kind: "opportunities",
      label: "Szanse sprzedaży",
      items: opportunities.map((o) => ({ id: o.id, href: `/crm/clients/${o.clientId}`, title: o.title, subtitle: o.client.name })),
    },
    {
      kind: "experts",
      label: "Eksperci",
      items: experts.map((e) => ({
        id: e.id,
        href: "/experts",
        title: e.fullName,
        subtitle: e.isActive ? e.specialty : `${e.specialty} · nieaktywny`,
      })),
    },
  ];
  return groups.filter((g) => g.items.length > 0);
}
