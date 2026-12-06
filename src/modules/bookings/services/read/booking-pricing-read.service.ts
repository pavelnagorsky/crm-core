import { Injectable } from '@nestjs/common';
import { BookingStatus, PriceAdjustmentKind, Prisma } from '@prisma/client';
import { DatabaseService } from '../../../../database/database.service.js';
import { BookingEditRef } from '../../interfaces/booking-edit-ref.interface.js';
import { BookingPriceChangeScope } from '../../interfaces/booking-price-change-scope.interface.js';

type Db = Prisma.TransactionClient;

/**
 * Read models of bookings for pricing: the edited booking, the client's history, the bookings a
 * price change reaches and the clients of a promotion. Read-only.
 */
@Injectable()
export class BookingPricingReadService {
  constructor(private readonly db: DatabaseService) {}

  /** Null when the booking does not exist; a deleted one comes with `deletedAt`. */
  findEditRef(id: string, db: Db = this.db): Promise<BookingEditRef | null> {
    return db.booking.findUnique({
      where: { id },
      select: { id: true, locationId: true, createdAt: true, deletedAt: true },
    });
  }

  /**
   * Live, not cancelled bookings of the client in any location of the brand; with `before` only
   * those made before it (and not it).
   */
  async clientHasBookings(
    clientId: string,
    before: { id: string; createdAt: Date } | null,
    db: Db = this.db,
  ): Promise<boolean> {
    const found = await db.booking.findFirst({
      where: {
        clientId,
        deletedAt: null,
        status: { not: BookingStatus.CANCELLED },
        ...(before && {
          id: { not: before.id },
          createdAt: { lt: before.createdAt },
        }),
      },
      select: { id: true },
    });
    return found !== null;
  }

  /**
   * Pending and confirmed bookings with a visit from the date on that include one of the
   * services, or are of one of the bundles.
   */
  countForPriceChange(
    scope: BookingPriceChangeScope,
    db: Db = this.db,
  ): Promise<number> {
    const { locationId, from, serviceIds, bundleIds } = scope;
    if (serviceIds.length === 0 && bundleIds.length === 0)
      return Promise.resolve(0);
    return db.booking.count({
      where: {
        locationId,
        deletedAt: null,
        status: { in: [BookingStatus.PENDING, BookingStatus.CONFIRMED] },
        OR: [
          {
            items: {
              some: { startAt: { gte: from }, serviceId: { in: [...serviceIds] } },
            },
          },
          {
            bundleId: { in: [...bundleIds] },
            items: { some: { startAt: { gte: from } } },
          },
        ],
      },
    });
  }

  /**
   * Distinct clients of the bookings a promotion page counts: confirmed or completed, the visit
   * started in the period, an item with the promotion.
   */
  async promotionClientIds(
    locationId: string,
    ruleId: string,
    since: Date | null,
    now: Date,
  ): Promise<string[]> {
    const items = await this.db.bookingItem.findMany({
      where: {
        locationId,
        booking: {
          status: { in: [BookingStatus.CONFIRMED, BookingStatus.COMPLETED] },
          deletedAt: null,
          clientId: { not: null },
          startAt: { ...(since && { gte: since }), lte: now },
        },
        priceAdjustments: {
          some: { kind: PriceAdjustmentKind.PROMOTION, ruleId },
        },
      },
      select: { booking: { select: { clientId: true } } },
    });
    return [
      ...new Set(
        items.flatMap((item) =>
          item.booking.clientId === null ? [] : [item.booking.clientId],
        ),
      ),
    ];
  }
}
