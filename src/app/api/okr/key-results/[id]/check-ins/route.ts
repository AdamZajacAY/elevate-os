import { prisma } from "@/lib/prisma";
import { withAuth, parseBody, ok, fail } from "@/server/api";
import { checkInCreateSchema } from "@/server/validators/schemas";
import { audit } from "@/server/services/audit";
import { objectiveRange } from "@/lib/kpi";
import { keyResultValue, loadMetricContext } from "@/server/services/kpi";

type Ctx = { params: Promise<{ id: string }> };

/**
 * Check-in rezultatu. Dla recznego niesie nowa wartosc i ja ustawia; dla
 * "z danych" zapisuje wartosc wyliczona w tej chwili — historia check-inow
 * pokazuje wtedy, jak wynik dojrzewal, mimo ze sam liczy sie na zywo.
 */
export const POST = withAuth<Ctx>("kpi", async (user, req, ctx) => {
  const { id } = await ctx.params;
  const keyResult = await prisma.keyResult.findUnique({
    where: { id },
    include: { objective: { select: { status: true, periodStart: true, periodEnd: true } } },
  });
  if (!keyResult) return fail(404, "Rezultat nie istnieje");
  if (keyResult.objective.status === "CLOSED") {
    return fail(409, "Cel jest zamknięty — check-in nie jest już możliwy");
  }

  const data = await parseBody(req, checkInCreateSchema);
  const manual = keyResult.kind !== "METRIC";
  if (manual && (data.value === undefined || data.value === null)) {
    return fail(422, "Podaj bieżącą wartość rezultatu");
  }

  let value: number | null;
  if (manual) {
    value = data.value!;
  } else {
    const metricCtx = await loadMetricContext();
    const range = objectiveRange(keyResult.objective.periodStart, keyResult.objective.periodEnd, metricCtx.now);
    value = keyResultValue(keyResult, range, false, metricCtx);
  }

  const [checkIn] = await prisma.$transaction([
    prisma.keyResultCheckIn.create({
      data: {
        keyResultId: id,
        value,
        confidence: data.confidence,
        note: data.note ?? null,
        authorId: user.id,
      },
    }),
    ...(manual ? [prisma.keyResult.update({ where: { id }, data: { currentValue: value } })] : []),
  ]);

  await audit(user.id, "CHECK_IN", "keyResult", id, { value, confidence: data.confidence });
  return ok(checkIn, 201);
});
