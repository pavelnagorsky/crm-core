import { Prisma } from '@prisma/client';
import { DashboardWidgetsRequestDto } from '../dto/dashboard-widgets-request.dto.js';
import { ResolvedRange } from './resolved-range.interface.js';
import { AggregateSnapshot } from '../../bookings/interfaces/aggregate-snapshot.interface.js';
import { HeatmapCell } from '../../bookings/interfaces/heatmap-cell.interface.js';
import { SeriesRow } from '../../bookings/interfaces/series-row.interface.js';
import { ChannelCount } from '../../bookings/interfaces/channel-count.interface.js';
import { StaffCount } from '../../bookings/interfaces/staff-count.interface.js';
import { TrafficSourceTotals } from '../../bookings/interfaces/traffic-source-totals.interface.js';
import { CertificateRevenueSeriesRow } from '../../loyalty/interfaces/certificate-revenue-series-row.interface.js';
import { ProductSalesSeriesRow } from '../../orders/aggregates/interfaces/product-sales-series-row.interface.js';
import { ProductSalesSnapshot } from '../../orders/aggregates/interfaces/product-sales-snapshot.interface.js';
import { ProductSalesStaffRow } from '../../orders/aggregates/interfaces/product-sales-staff-row.interface.js';

export interface DashboardReadContext {
  locationId: string;
  dto: DashboardWidgetsRequestDto;
  range: ResolvedRange;
  bookingSnapshot: AggregateSnapshot;
  previousBookingSnapshot?: AggregateSnapshot;
  bookingSeries: SeriesRow[];
  previousBookingSeries: SeriesRow[];
  productSnapshot: ProductSalesSnapshot;
  previousProductSnapshot?: ProductSalesSnapshot;
  productSeries: ProductSalesSeriesRow[];
  previousProductSeries: ProductSalesSeriesRow[];
  /**
   * Loyalty adjustment of revenue (certificate and abonement sales - redemptions - money paid back at a void), zero
   * when a staff, service or category filter is set: a certificate or an abonement belongs to none of them.
   */
  loyaltyRevenue: Prisma.Decimal;
  previousLoyaltyRevenue?: Prisma.Decimal;
  certificateSales: Prisma.Decimal;
  abonementSales: Prisma.Decimal;
  loyaltySeries: CertificateRevenueSeriesRow[];
  previousLoyaltySeries: CertificateRevenueSeriesRow[];
  channelRows: ChannelCount[];
  trafficTotals?: TrafficSourceTotals;
  heatmapCells: HeatmapCell[];
  staffRevenueRows: StaffCount[];
  staffCompletedRows: StaffCount[];
  productStaffRows: ProductSalesStaffRow[];
}
