import { prisma } from "@/lib/prisma";
import { withAuth, parseBody, ok, fail } from "@/server/api";
import { kpiEntryCreateSchema } from "@/server/validators/schemas";
import { audit } from "@/server/services/audit";
import { MANUAL_METRIC } from "@/lib/kpi";

type Ctx = { params: Promise<{ id: string }> };

/** Wpis wartosci wskaznika recznego. */
export const POST = withAuth<Ctx>("kpi", async (user, req, ctx) => {
  const { id } = await ctx.params;
  const kpi = await prisma.kpiDefinition.findUnique({ where: { id }, select: { metric: true } });
  if (!kpi) return fail(404, "Wskaźnik nie istnieje");
  // Wskaznik z katalogu liczy sie z danych — wpis reczny bylby ignorowany
  // i dawal zludzenie, ze cos zmienil.
  if (kpi.metric !== MANUAL_METRIC) {
    return fail(409, "Ten wskaźnik liczy się z danych systemu — nie przyjmuje wpisów ręcznych");
  }

  const data = await parseBody(req, kpiEntryCreateSchema);
  const entry = await prisma.kpiEntry.create({
    data: { kpiId: id, date: data.date, value: data.value, note: data.note ?? null, authorId: user.id },
  });

  await audit(user.id, "CREATE", "kpiEntry", entry.id, { kpiId: id, value: data.value });
  return ok(entry, 201);
});
