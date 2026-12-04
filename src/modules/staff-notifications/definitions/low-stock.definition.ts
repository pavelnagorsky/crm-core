import { StaffNotificationKind, StaffNotificationTopic } from '@prisma/client';
import { StockFell } from '../../inventory/events/inventory.events.js';
import { staffLowStockEmail } from '../emails/staff-low-stock.email.js';
import { StaffNotificationLinkType } from '../enums/staff-notification-link-type.enum.js';
import { defineStaffNotification } from './define-staff-notification.js';
import { locationSource } from './staff-notification-sources.js';

/**
 * Products of one stock operation fell to or below their minimum: everyone who sees the stock, at
 * once, one notification per operation, products by name.
 */
export const lowStock = defineStaffNotification({
  name: 'low-stock',
  on: [StockFell],
  when: (event) => event.data.products.length > 0,
  kind: StaffNotificationKind.LOW_STOCK,
  topic: StaffNotificationTopic.LOW_STOCK,
  source: (event) => locationSource(event.locationId),
  // As before events: the one who posted a stock document hears about low stock too.
  notifyActor: true,
  audience: { byAccess: (access) => access.inventory },
  data: (_source, event) => ({
    kind: StaffNotificationKind.LOW_STOCK,
    products: [...event.data.products]
      .sort((a, b) => a.name.localeCompare(b.name, 'ru'))
      .map(({ name, unit, quantityOnHand, reorderLevel }) => ({
        name,
        unit,
        quantityOnHand,
        reorderLevel,
      })),
  }),
  link: ({ locationId }) => ({
    type: StaffNotificationLinkType.INVENTORY_LOW_STOCK,
    locationId,
  }),
  email: staffLowStockEmail,
});
