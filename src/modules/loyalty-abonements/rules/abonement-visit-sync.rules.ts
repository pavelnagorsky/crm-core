import { BookingStatus } from '@prisma/client';
import { AbonementSyncItem } from '../interfaces/abonement-sync-item.interface.js';
import { AbonementSyncLine } from '../interfaces/abonement-sync-line.interface.js';
import { AbonementVisitSyncPlan } from '../interfaces/abonement-visit-sync-plan.interface.js';
import { netVisitsByItem } from './abonement-reserve.rules.js';

/**
 * The item must be written off (docs/loyalty-stage3-api.md, section 6): it goes by an abonement
 * and the booking is COMPLETED, or a NO_SHOW whose decision writes off. A deleted booking writes
 * nothing off.
 */
export function shouldWriteOff(
  booking: { status: BookingStatus; deleted: boolean },
  item: Pick<AbonementSyncItem, 'accountId' | 'counterId' | 'noShowWritesOff'>,
): boolean {
  if (booking.deleted || !item.accountId || !item.counterId) return false;
  if (booking.status === BookingStatus.COMPLETED) return true;
  return (
    booking.status === BookingStatus.NO_SHOW && item.noShowWritesOff === true
  );
}

/**
 * Brings the VISIT lines of a booking to what its items need: an item that needs a visit and has
 * no net VISIT on its abonement gets one; a net VISIT that is not needed (or is on another
 * abonement than the item now) is reversed. The same state gives an empty plan, so a repeated
 * or late event writes nothing and the order of events does not matter.
 */
export function planVisitSync(
  booking: { status: BookingStatus; deleted: boolean },
  items: readonly AbonementSyncItem[],
  lines: readonly AbonementSyncLine[],
): AbonementVisitSyncPlan {
  const byItem = new Map(items.map((item) => [item.id, item]));
  const accountsByItem = new Map<string, Set<string>>();
  for (const line of lines) {
    const accounts = accountsByItem.get(line.bookingItemId) ?? new Set();
    accounts.add(line.accountId);
    accountsByItem.set(line.bookingItemId, accounts);
  }
  const plan: AbonementVisitSyncPlan = { reverse: [], record: [] };
  for (const [bookingItemId, accounts] of accountsByItem) {
    const item = byItem.get(bookingItemId);
    for (const accountId of [...accounts].sort()) {
      const net =
        netVisitsByItem(
          lines.filter(
            (line) =>
              line.bookingItemId === bookingItemId &&
              line.accountId === accountId,
          ),
        ).get(bookingItemId) ?? 0;
      const keep =
        !!item &&
        shouldWriteOff(booking, item) &&
        item.accountId === accountId;
      // A kept visit stays once; anything more (or not needed) goes back.
      const surplus = keep ? net - 1 : net;
      for (let i = 0; i < surplus; i++)
        plan.reverse.push({ bookingItemId, accountId });
    }
  }
  for (const item of items) {
    if (!shouldWriteOff(booking, item)) continue;
    const net =
      netVisitsByItem(
        lines.filter(
          (line) =>
            line.bookingItemId === item.id &&
            line.accountId === item.accountId,
        ),
      ).get(item.id) ?? 0;
    if (net <= 0) plan.record.push(item);
  }
  return plan;
}
