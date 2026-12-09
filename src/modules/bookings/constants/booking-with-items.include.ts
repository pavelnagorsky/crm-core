import { bookingItemAbonementSelect } from './booking-item-abonement.select.js';

/**
 * Items in order with their price layers (the layers in their stored order) and the abonement
 * counter an item goes by.
 */
export const bookingWithItemsInclude = {
  acquiredClient: { select: { id: true } },
  items: {
    orderBy: { sortOrder: 'asc' as const },
    include: {
      priceAdjustments: { orderBy: { sortOrder: 'asc' as const } },
      abonementCounter: bookingItemAbonementSelect,
    },
  },
};
