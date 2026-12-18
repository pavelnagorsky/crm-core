import { BookingItemPriceAdjustment } from '@prisma/client';
import { PriceLayerRole } from '../../pricing/engine/enums/price-layer-role.enum.js';
import { priceLayerRole } from '../../pricing/engine/price-layer-role.js';

/**
 * The discount layer of an item (one at most: discounts never add up), or null. `abonement`:
 * the client sees a visit by an abonement as one too («По абонементу», the whole price).
 */
export function itemDiscount(
  adjustments: readonly BookingItemPriceAdjustment[] | undefined,
  abonement = false,
): BookingItemPriceAdjustment | null {
  return (
    adjustments?.find((adjustment) => {
      const role = priceLayerRole(adjustment.kind);
      return (
        role === PriceLayerRole.DISCOUNT ||
        (abonement && role === PriceLayerRole.ABONEMENT)
      );
    }) ?? null
  );
}
