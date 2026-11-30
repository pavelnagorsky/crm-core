import { ForbiddenException, Injectable } from '@nestjs/common';
import { Location, Prisma } from '@prisma/client';
import { MoneyUtils } from '../../../../shared/money/money.utils.js';
import { Claim } from '../../../access/enums/claim.enum.js';
import { hasPermission } from '../../../access/utils/assert-permission.js';
import { Read } from '../../../access/utils/permission.js';
import { TokenPayloadDto } from '../../../auth/dto/token-payload.dto.js';
import { ClientBookingStatsService } from '../../../bookings/aggregates/services/client-booking-stats.service.js';
import { BookingWithItems } from '../../../bookings/interfaces/booking-with-items.interface.js';
import { ClientsService } from '../../../clients/services/clients.service.js';
import { PaymentTracking } from '../../../location/interfaces/payment-tracking.interface.js';
import { LocationService } from '../../../location/services/location.service.js';
import { ClientOrderStatsService } from '../../../orders/aggregates/services/client-order-stats.service.js';
import { PaymentsFacade } from '../../../payments/payments.facade.js';
import { ClientReviewStatsService } from '../../../reviews/services/client-review-stats.service.js';
import { StaffAccessService } from '../../../staff/services/staff-access.service.js';
import { ClientMoneyDocument } from '../interfaces/client-money-document.interface.js';
import { ClientMoneyView } from '../interfaces/client-money-view.interface.js';
import { ClientNextBookingStats } from '../interfaces/client-next-booking-stats.interface.js';
import { ClientStats } from '../interfaces/client-stats.interface.js';
import { buildMoneyDocuments } from '../rules/client-money-documents.rules.js';
import { unpaidAmount } from '../rules/client-money-unpaid.rules.js';
import { moneyByCurrency } from '../rules/client-money.rules.js';
import { monthlyStats } from '../rules/client-months.rules.js';
import { reviewAverage } from '../rules/client-review-stats.rules.js';
import { topItems } from '../rules/client-top.rules.js';
import {
  averageIntervalDays,
  noShowPercent,
} from '../rules/client-visit-stats.rules.js';

/**
 * Statistics of the client card across all active locations of the brand. Each domain reads
 * its own tables (bookings, orders, reviews, payments); this service only composes them with
 * the payment rules. Money, months and tops need client:read on the brand.
 */
@Injectable()
export class ClientStatsService {
  constructor(
    private readonly clients: ClientsService,
    private readonly locations: LocationService,
    private readonly bookings: ClientBookingStatsService,
    private readonly orders: ClientOrderStatsService,
    private readonly reviews: ClientReviewStatsService,
    private readonly payments: PaymentsFacade,
    private readonly staffAccess: StaffAccessService,
  ) {}

  async getStats(
    brandId: string,
    clientId: string,
    token: TokenPayloadDto,
    requestedTimezone?: string,
    now = new Date(),
  ): Promise<ClientStats> {
    await this.clients.findInBrand(brandId, clientId);
    const locations = new Map(
      (await this.locations.listByBrand(brandId)).map(
        (location) => [location.id, location] as const,
      ),
    );
    const timezone =
      requestedTimezone ?? [...locations.values()][0]?.timezone ?? 'UTC';
    const canReadMoney = hasPermission(token, Read(Claim.CLIENT), brandId);

    const [counts, reviewTotals, bookedIds, soldIds, next, view] =
      await Promise.all([
        this.bookings.visitCounts(clientId),
        this.reviews.totals(clientId),
        this.bookings.bookedLocationIds(clientId),
        this.orders.soldLocationIds(clientId),
        this.bookings.nextBooking(clientId, now),
        canReadMoney
          ? this.moneyView(clientId, locations, timezone, now)
          : null,
      ]);

    return {
      visits: {
        completed: counts.completed,
        cancelled: counts.cancelled,
        cancelledByClient: counts.cancelledByClient,
        cancelledByStaff: counts.cancelledByStaff,
        noShows: counts.noShows,
        noShowPercent: noShowPercent(counts.completed, counts.noShows),
        firstAt: counts.firstAt,
        lastAt: counts.lastAt,
        averageIntervalDays: averageIntervalDays(
          counts.firstAt,
          counts.lastAt,
          counts.completed,
          timezone,
        ),
      },
      reviews: {
        count: reviewTotals.count,
        average: reviewAverage(reviewTotals.count, reviewTotals.ratingSum),
      },
      locationsCount: new Set([...bookedIds, ...soldIds]).size,
      nextBooking: next
        ? await this.nextBookingStats(next, locations, token, canReadMoney)
        : null,
      money: view?.money ?? null,
      monthly: view?.monthly ?? null,
      top: view?.top ?? null,
    };
  }

  private async moneyView(
    clientId: string,
    locations: ReadonlyMap<string, Location>,
    timezone: string,
    now: Date,
  ): Promise<ClientMoneyView> {
    const [visits, visitOrders, sales, services, staff, products] =
      await Promise.all([
        this.bookings.completedVisits(clientId),
        this.orders.visitOrders(clientId),
        this.orders.sales(clientId),
        this.bookings.topServices(clientId),
        this.bookings.topStaff(clientId),
        this.orders.topProducts(clientId),
      ]);
    const currencyByLocation = new Map(
      [...locations].map(([id, location]) => [id, location.currency]),
    );
    const documents = await this.withUnpaid(
      buildMoneyDocuments(visits, visitOrders, sales, currencyByLocation),
      locations,
    );
    return {
      money: moneyByCurrency(documents),
      monthly: monthlyStats(documents, now, timezone),
      top: {
        services: topItems(
          services.map((row) => ({
            ...row,
            unit: null,
            count: MoneyUtils.decimal(row.count),
          })),
          currencyByLocation,
        ),
        staff: topItems(
          staff.map((row) => ({
            ...row,
            unit: null,
            count: MoneyUtils.decimal(row.count),
          })),
          currencyByLocation,
        ),
        products: topItems(
          products.map((row) => ({ ...row, count: row.quantity })),
          currencyByLocation,
        ),
      },
    };
  }

  /** Marks what is still unpaid by the payment rules of each location. */
  private async withUnpaid(
    documents: readonly ClientMoneyDocument[],
    locations: ReadonlyMap<string, Location>,
  ): Promise<ClientMoneyDocument[]> {
    const totals = await this.payments.totalsByOrders(
      documents.flatMap((document) =>
        document.orderId ? [document.orderId] : [],
      ),
    );
    return documents.map((document) => {
      const location = locations.get(document.locationId);
      if (!location) return document;
      const tracking: PaymentTracking = {
        mode: location.paymentTrackingMode,
        since: location.paymentTrackingSince,
      };
      return {
        ...document,
        unpaid: unpaidAmount(
          document,
          document.orderId ? totals.get(document.orderId) : undefined,
          tracking,
        ),
      };
    });
  }

  private async nextBookingStats(
    booking: BookingWithItems,
    locations: ReadonlyMap<string, Location>,
    token: TokenPayloadDto,
    canReadMoney: boolean,
  ): Promise<ClientNextBookingStats | null> {
    const location = locations.get(booking.locationId);
    if (!location) return null;
    const unique = (values: string[]) => [...new Set(values)];
    return {
      id: booking.id,
      locationId: location.id,
      locationName: location.name,
      timezone: location.timezone,
      startAt: booking.startAt,
      services: unique(booking.items.map((item) => item.serviceTitle)),
      staff: unique(booking.items.map((item) => item.staffName)),
      total: canReadMoney
        ? booking.items.reduce(
            (sum: Prisma.Decimal, item) =>
              sum.plus(item.customPrice ?? item.chargedPrice),
            MoneyUtils.decimal(0),
          )
        : null,
      currency: location.currency,
      canOpen: await this.canOpenBooking(token, booking),
    };
  }

  /** booking:read of the location, or booking.own:read when the caller is one of the staff. */
  private async canOpenBooking(
    token: TokenPayloadDto,
    booking: BookingWithItems,
  ): Promise<boolean> {
    try {
      const ownStaffId = await this.staffAccess.resolveStaffId(
        token,
        booking.locationId,
        Read(Claim.BOOKING),
        Read(Claim.BOOKING_OWN),
      );
      return (
        !ownStaffId || booking.items.some((item) => item.staffId === ownStaffId)
      );
    } catch (error) {
      if (error instanceof ForbiddenException) return false;
      throw error;
    }
  }
}
