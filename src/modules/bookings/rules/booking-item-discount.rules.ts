import {
  BookingItemPriceAdjustment,
  PriceAdjustmentKind,
} from '@prisma/client';

const DISCOUNT_KINDS: ReadonlySet<PriceAdjustmentKind> = new Set([
  PriceAdjustmentKind.PROMOTION,
  PriceAdjustmentKind.CLIENT_DISCOUNT,
]);

/**
 * The discount layer of an item (one at most: discounts never add up), or null. `abonement`:
 * the client sees a visit by an abonement as one too («По абонементу», the whole price).
 */
export function itemDiscount(
  adjustments: readonly BookingItemPriceAdjustment[] | undefined,
  abonement = false,
): BookingItemPriceAdjustment | null {
  return (
    adjustments?.find(
      (adjustment) =>
        DISCOUNT_KINDS.has(adjustment.kind) ||
        (abonement && adjustment.kind === PriceAdjustmentKind.ABONEMENT),
    ) ?? null
  );
}
