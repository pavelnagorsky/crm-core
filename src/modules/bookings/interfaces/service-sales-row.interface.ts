import { Prisma } from '@prisma/client';

/** One service in completed visits: how often, for how much, and how often with a discount. */
export interface ServiceSalesRow {
  serviceId: string;
  title: string;
  categoryId: string | null;
  categoryName: string | null;
  count: number;
  revenue: Prisma.Decimal;
  /** Items with a discount or a price lowered by hand. */
  discounted: number;
}
