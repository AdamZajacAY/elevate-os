import { prisma } from "@/lib/prisma";
import { PRIORITY_LABEL, TASK_KIND_LABEL, TASK_STATUS_LABEL, labelOf } from "@/lib/domain";
import { formatDate } from "@/lib/format";

/**
 * Historia zmian zadania z dziennika audytu — kto, kiedy i co zmienil, w zdaniach
 * zamiast surowego JSON. Dziennik i tak zapisuje kazda zmiane; brakowalo tylko
 * widoku przy zadaniu (audyt funkcjonalny, sekcja B: "Historia zmian na zadaniu").
 *
 * Tresci opisu nie pokazujemy — samo "zmieniono opis". Pola zadania nie sa finansowe,
 * wiec historia jest widoczna dla kazdego, kto widzi zadanie.
 */

export type HistoryEntry = { id: string; at: Date; who: string; text: string };

const HISTORY_LIMIT = 50;

type Meta = Record<string, unknown>;

function parseMeta(meta: string | null): Meta {
  if (!meta) return {};
  try {
    const parsed = JSON.parse(meta);
    return parsed && typeof parsed === "object" ? (parsed as Meta) : {};
  } catch {
    return {};
  }
}

function describeUpdate(meta: Meta, names: Map<string, string>): string {
  const parts: string[] = [];
  const person = (id: unknown) => (typeof id === "string" ? names.get(id) ?? "osoba spoza listy" : "nikt");
  const date = (v: unknown) => (v ? formatDate(String(v)) : "brak");

  for (const [key, value] of Object.entries(meta)) {
    switch (key) {
      case "status":
        parts.push(`status → ${labelOf(TASK_STATUS_LABEL, String(value))}`);
        break;
      case "priority":
        parts.push(`priorytet → ${labelOf(PRIORITY_LABEL, String(value))}`);
        break;
      case "assigneeId":
        parts.push(`wykonawca → ${person(value)}`);
        break;
      case "title":
        parts.push(`tytuł → „${String(value)}”`);
        break;
      case "description":
        parts.push(value ? "zmieniono opis" : "usunięto opis");
        break;
      case "dueDate":
        parts.push(`termin → ${date(value)}`);
        break;
      case "startAt":
        parts.push(`początek → ${date(value)}`);
        break;
      case "estimatedHours":
        parts.push(value === null ? "usunięto szacunek godzin" : `szacunek → ${value} h`);
        break;
      case "kind":
        parts.push(`rodzaj → ${labelOf(TASK_KIND_LABEL, String(value))}`);
        break;
      case "stageId":
        parts.push(value ? "zmieniono etap harmonogramu" : "odpięto od etapu harmonogramu");
        break;
      case "expertId":
        parts.push(value ? "zmieniono eksperta" : "usunięto eksperta");
        break;
      case "location":
        parts.push(value ? `miejsce → ${String(value)}` : "usunięto miejsce");
        break;
      case "contactId":
        parts.push(value ? "zmieniono osobę kontaktową" : "usunięto osobę kontaktową");
        break;
      case "scope":
      case "following":
      case "skipped":
      case "hasTime":
        break;
      default:
        parts.push(`zmieniono: ${key}`);
    }
  }
  if (meta.scope === "following" && typeof meta.following === "number" && meta.following > 0) {
    parts.push(`(także ${meta.following} kolejnych w serii)`);
  }
  return parts.length ? parts.join(", ") : "zmieniono zadanie";
}

export async function taskHistory(taskId: string): Promise<HistoryEntry[]> {
  const rows = await prisma.auditLog.findMany({
    where: {
      entityId: taskId,
      entity: { in: ["task", "taskCollaborator"] },
    },
    select: { id: true, action: true, entity: true, meta: true, createdAt: true, user: { select: { fullName: true } } },
    orderBy: { createdAt: "desc" },
    take: HISTORY_LIMIT,
  });

  const metas = rows.map((r) => parseMeta(r.meta));
  const ids = new Set<string>();
  for (const m of metas) {
    for (const key of ["assigneeId", "userId"]) {
      if (typeof m[key] === "string") ids.add(m[key] as string);
    }
  }
  const users = ids.size
    ? await prisma.user.findMany({ where: { id: { in: [...ids] } }, select: { id: true, fullName: true } })
    : [];
  const names = new Map(users.map((u) => [u.id, u.fullName]));

  return rows.map((row, i) => {
    const meta = metas[i];
    let text: string;
    if (row.entity === "taskCollaborator") {
      const who = typeof meta.userId === "string" ? names.get(meta.userId) ?? "osoba spoza listy" : "osoba";
      text = row.action === "CREATE" ? `dodano współpracownika: ${who}` : `usunięto współpracownika: ${who}`;
    } else if (row.action === "CREATE") {
      text = "utworzono zadanie";
    } else if (row.action === "UPDATE") {
      text = describeUpdate(meta, names);
    } else {
      text = row.action.toLowerCase();
    }
    return { id: row.id, at: row.createdAt, who: row.user?.fullName ?? "System", text };
  });
}
