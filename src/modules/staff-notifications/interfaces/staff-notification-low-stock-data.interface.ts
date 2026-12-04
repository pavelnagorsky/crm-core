import { StaffNotificationKind } from '@prisma/client';
import { StaffNoticeProduct } from './staff-notice-product.interface.js';

/** Products of one stock operation fell to or below their minimum. */
export interface StaffNotificationLowStockData {
  kind: typeof StaffNotificationKind.LOW_STOCK;
  /** By name. */
  products: StaffNoticeProduct[];
}
