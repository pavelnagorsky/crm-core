import { BookingStatus, LoyaltyEntryKind } from '@prisma/client';
import { AbonementHeldItem } from '../interfaces/abonement-held-item.interface.js';

/** A booking item on an abonement as the reserve query reads it. */
export interface AbonementReserveCandidate extends AbonementHeldItem {
  /** The no-show decision: null - none. */
  noShowWritesOff: boolean | null;
}

/** Net VISIT lines per booking item: VISIT +1, VISIT_REVERSAL -1. */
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

/**
 * Items that hold a visit (docs/loyalty-stage3-api.md, section 5, «Резерв»): the booking is not
 * cancelled or deleted (the caller's query), not a no-show without write-off, and the item has
 * no net VISIT yet. A completed visit that the subscriber has not written off yet still holds.
 * A no-show without a decision still holds, as in the pricing reserve: the first sync decides.
 */
export function heldItems(
  candidates: readonly AbonementReserveCandidate[],
  netByItem: ReadonlyMap<string, number>,
): AbonementHeldItem[] {
  return candidates
    .filter(
      (item) =>
        (item.status !== BookingStatus.NO_SHOW || item.noShowWritesOff !== false) &&
        (netByItem.get(item.bookingItemId) ?? 0) <= 0,
    )
    .map(({ noShowWritesOff: _decision, ...item }) => item);
}

/** Held visits by counter id. */
export function reservedByCounter(
  held: readonly Pick<AbonementHeldItem, 'counterId'>[],
): Map<string, number> {
  const reserved = new Map<string, number>();
  for (const item of held)
    reserved.set(item.counterId, (reserved.get(item.counterId) ?? 0) + 1);
  return reserved;
}
