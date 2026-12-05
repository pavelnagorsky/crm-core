import { LoyaltyEntryKind } from '@prisma/client';

/**
 * Net VISIT lines per booking item: VISIT +1, VISIT_REVERSAL -1. Above 0 the item is written
 * off; the reserve query (`AbonementReserveQuery`) counts it the same way in SQL.
 */
export function netVisitsByItem(
  lines: readonly { bookingItemId: string | null; kind: LoyaltyEntryKind }[],
): Map<string, number> {
  const net = new Map<string, number>();
  for (const line of lines) {
    if (!line.bookingItemId) continue;
    const step =
      line.kind === LoyaltyEntryKind.VISIT
        ? 1
        : line.kind === LoyaltyEntryKind.VISIT_REVERSAL
          ? -1
          : 0;
    net.set(line.bookingItemId, (net.get(line.bookingItemId) ?? 0) + step);
  }
  return net;
}
