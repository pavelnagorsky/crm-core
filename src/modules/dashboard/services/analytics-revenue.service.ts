import { Injectable } from '@nestjs/common';
import { BookingStatus, Prisma } from '@prisma/client';
import { MoneyUtils } from '../../../shared/money/money.utils.js';
import { BookingsAggregatesService } from '../../bookings/aggregates/services/bookings-aggregates.service.js';
import { OrdersAggregatesService } from '../../orders/aggregates/services/orders-aggregates.service.js';
import { LoyaltyFacade } from '../../loyalty/loyalty.facade.js';
import { AnalyticsRevenue } from '../interfaces/analytics-revenue.interface.js';
import { AnalyticsRevenueRange } from '../interfaces/analytics-revenue-range.interface.js';
import {
  avgCheck,
  revenue,
  revenueByKind,
} from '../rules/revenue-definition.js';

@Injectable()
export class AnalyticsRevenueService {
  constructor(
    private readonly bookings: BookingsAggregatesService,
    private readonly orders: OrdersAggregatesService,
    private readonly loyalty: LoyaltyFacade,
  ) {}

  async forRange(range: AnalyticsRevenueRange): Promise<AnalyticsRevenue> {
    const [
      bookingSnapshot,
      productSeries,
      loyaltyAdjustment,
      certificates,
      abonements,
    ] = await Promise.all([
      this.bookings.snapshot({
        locationIds: [range.locationId],
        from: range.from,
        to: range.to,
      }),
      this.orders.productSalesSeries({
        locationIds: [range.locationId],
        from: range.from,
        to: range.to,
        granularity: range.granularity,
        timezone: range.timezone,
      }),
      this.loyalty.loyaltyRevenue({
        locationId: range.locationId,
        from: range.from,
        to: range.to,
      }),
      this.loyalty.certificateMovement({
        locationId: range.locationId,
        from: range.from,
        to: range.to,
      }),
      this.loyalty.abonementMovement({
        locationId: range.locationId,
        from: range.from,
        to: range.to,
      }),
    ]);

    const completed = bookingSnapshot.byStatus.get(BookingStatus.COMPLETED);
    const services = completed?.revenue ?? MoneyUtils.decimal(0);
    const visits = completed?.count ?? 0;
    const products = productSeries.reduce(
      (sum: Prisma.Decimal, row) => sum.plus(row.revenue),
      MoneyUtils.decimal(0),
    );
    const certificateSales = certificates.sold;
    const abonementSales = abonements.sold;
    const total = revenue(services, products, loyaltyAdjustment);

    return {
      services,
      products,
      loyalty: loyaltyAdjustment,
      total,
      visits,
      avgCheck: avgCheck(total, visits),
      byKind: revenueByKind(
        services,
        products,
        certificateSales,
        abonementSales,
        loyaltyAdjustment,
      ),
      bookingSnapshot,
      productSeries,
    };
  }
}
