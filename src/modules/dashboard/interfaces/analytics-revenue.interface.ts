import { Prisma } from '@prisma/client';
import { AggregateSnapshot } from '../../bookings/interfaces/aggregate-snapshot.interface.js';
import { ProductSalesSeriesRow } from '../../orders/aggregates/interfaces/product-sales-series-row.interface.js';
import { RevenueKindAmount } from './revenue-kind-amount.interface.js';

export interface AnalyticsRevenue {
  services: Prisma.Decimal;
  products: Prisma.Decimal;
  loyalty: Prisma.Decimal;
  total: Prisma.Decimal;
  visits: number;
  avgCheck: Prisma.Decimal;
  byKind: RevenueKindAmount[];
  /** The reads the figures came from, so a tab that charts them does not query twice. */
  bookingSnapshot: AggregateSnapshot;
  productSeries: ProductSalesSeriesRow[];
}
