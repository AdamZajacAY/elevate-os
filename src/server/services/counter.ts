import { prisma } from "@/lib/prisma";
import type { Prisma } from "../../../generated/prisma/client";

/**
 * Numeracja kodow (PRJ-0001, ZAD-0042) — inkrement w transakcji,
 * zeby dwa rownolegle zapisy nie dostaly tego samego numeru.
 */
export async function nextCode(prefix: string, key = prefix): Promise<string> {
  const counter = await prisma.$transaction(async (tx) => {
    const existing = await tx.counter.findUnique({ where: { key } });
    if (!existing) return tx.counter.create({ data: { key, value: 1 } });
    return tx.counter.update({ where: { key }, data: { value: { increment: 1 } } });
  });
  return `${prefix}-${String(counter.value).padStart(4, "0")}`;
}

/**
 * Kilka kolejnych kodow naraz, w transakcji wolajacego — wystapienia serii
 * dostaja numery razem z zapisem, a wycofana transakcja nie zjada numerow.
 */
export async function nextCodes(
  tx: Prisma.TransactionClient,
  prefix: string,
  count: number,
  key = prefix,
): Promise<string[]> {
  if (count <= 0) return [];
  const existing = await tx.counter.findUnique({ where: { key } });
  const counter = existing
    ? await tx.counter.update({ where: { key }, data: { value: { increment: count } } })
    : await tx.counter.create({ data: { key, value: count } });
  const first = counter.value - count + 1;
  return Array.from({ length: count }, (_, i) => `${prefix}-${String(first + i).padStart(4, "0")}`);
}
