import { Prisma } from '@prisma/client';

export interface PriceAnalyticsStaffRow {
  /** null: items without a staff member or seller. */
  staffId: string | null;
  name: string | null;
  avatarUrl: string | null;
  bookingsCount: number;
  salesCount: number;
  regular: Prisma.Decimal;
  surcharges: Prisma.Decimal;
  discounts: Prisma.Decimal;
  /** The CUSTOM_PRICE_DOWN part of discounts. */
  customDiscounts: Prisma.Decimal;
  received: Prisma.Decimal;
  /** Distinct bookings and sales with a price lowered by hand. */
  customDiscountBookingsCount: number;
  /** customDiscounts as a share of the price-list total (regular + surcharges), one decimal. */
  customDiscountPct: number;
}
