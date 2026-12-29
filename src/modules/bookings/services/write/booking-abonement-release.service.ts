import { Injectable } from '@nestjs/common';
import { AbonementChoiceMode, Prisma } from '@prisma/client';
import { requireTransaction } from '../../../../shared/database/transactions/transaction-context.js';
import { DatabaseService } from '../../../../database/database.service.js';
import { bookingWithItemsInclude } from '../../constants/booking-with-items.include.js';
import { AbonementReleasePreviewItem } from '../../interfaces/abonement-release-preview-item.interface.js';
import { AbonementReleaseRange } from '../../interfaces/abonement-release-range.interface.js';
import { AbonementReleaseRequest } from '../../interfaces/abonement-release-request.interface.js';
import { AbonementReleaseRow } from '../../interfaces/abonement-release-row.interface.js';
import { BookingWithItems } from '../../interfaces/booking-with-items.interface.js';
import { ReleasedAbonementBooking } from '../../interfaces/released-abonement-booking.interface.js';
import { BookingEventsService } from '../booking-events.service.js';
import { BookingRepricingService } from './booking-repricing.service.js';

type Item = BookingWithItems['items'][number];

/** The columns of an item taken off its abonement: «Без абонемента». */
const RELEASED = {
  abonementChoice: AbonementChoiceMode.NONE,
  abonementAccountId: null,
  abonementCounterId: null,
  abonementVisitPrice: null,
} as const;

/**
 * Future bookings taken off an abonement that no longer covers them (docs/loyalty-stage3-api.md,
 * section 5): items of PENDING and CONFIRMED bookings from today in the zone of their location.
 */
@Injectable()
export class BookingAbonementReleaseService {
  constructor(
    private readonly db: DatabaseService,
    private readonly repricing: BookingRepricingService,
    private readonly events: BookingEventsService,
  ) {}

  /**
   * In the caller's transaction (the abonement release subscriber): the items go to «Без
   * абонемента», are priced again by the current rules, and each booking gets `booking.updated`
   * with the reason. Bookings are locked in id order; the location lock is not taken. Items
   * released already are not found again, so a repeat changes nothing.
   */
  async release(
    request: AbonementReleaseRequest,
  ): Promise<ReleasedAbonementBooking[]> {
    requireTransaction();
    const rows = await this.db.$queryRaw<AbonementReleaseRow[]>(
      this.candidates(request.accountId, request, true),
    );
    const released: ReleasedAbonementBooking[] = [];
    for (const [bookingId, itemIds] of this.byBooking(rows)) {
      const old = await this.db.booking.findUniqueOrThrow({
        where: { id: bookingId },
        include: bookingWithItemsInclude,
      });
      const repricing = await this.repricing.planRelease(old, itemIds);
      const items = old.items.filter((item) => itemIds.has(item.id));
      await this.db.bookingItem.updateMany({
        where: { id: { in: [...itemIds] } },
        data: RELEASED,
      });
      const updated = await this.db.booking.update({
        where: { id: bookingId },
        data: {
          items: {
            update:
              repricing?.itemUpdates ??
              items.map((item) => this.listPrice(item)),
          },
        },
        include: bookingWithItemsInclude,
      });
      await this.events.abonementReleased(old, updated, request.reason);
      released.push({
        bookingId,
        startAt: this.startAt(items),
        serviceTitle: this.joined(items.map((item) => item.serviceTitle)),
      });
    }
    return released.sort((a, b) => a.startAt.getTime() - b.startAt.getTime());
  }

  /**
   * The bookings `release` would take off the abonement now, earliest first.
   */
  async preview(
    accountId: string,
    range: AbonementReleaseRange,
  ): Promise<AbonementReleasePreviewItem[]> {
    const rows = await this.db.$queryRaw<AbonementReleaseRow[]>(
      this.candidates(accountId, range, false),
    );
    if (rows.length === 0) return [];
    const items = await this.db.bookingItem.findMany({
      where: { id: { in: rows.map((row) => row.itemId) } },
      select: {
        bookingId: true,
        startAt: true,
        serviceTitle: true,
        staffName: true,
      },
      orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }],
    });
    return [...this.byBooking(rows).keys()]
      .map((bookingId) => {
        const own = items.filter((item) => item.bookingId === bookingId);
        return {
          bookingId,
          startAt: this.startAt(own),
          serviceTitle: this.joined(own.map((item) => item.serviceTitle)),
          staffName: this.joined(own.map((item) => item.staffName)),
        };
      })
      .sort((a, b) => a.startAt.getTime() - b.startAt.getTime());
  }

  /**
   * Items going by the abonement in PENDING and CONFIRMED bookings, from the start of today
   * (and of `from`) to the end of `to`, in the zone of the booking location; with
   * `exceptClientId`, only bookings of other clients.
   */
  private candidates(
    accountId: string,
    range: AbonementReleaseRange &
      Pick<AbonementReleaseRequest, 'exceptClientId'>,
    lock: boolean,
  ): Prisma.Sql {
    const otherClient = range.exceptClientId
      ? Prisma.sql`AND b."clientId" IS DISTINCT FROM ${range.exceptClientId}`
      : Prisma.empty;
    const fromStart = range.from
      ? Prisma.sql`AND bi."startAt" >= ((${range.from}::date)::timestamp AT TIME ZONE l."timezone") AT TIME ZONE 'UTC'`
      : Prisma.empty;
    const toEnd = range.to
      ? Prisma.sql`AND bi."startAt" < ((${range.to}::date + 1)::timestamp AT TIME ZONE l."timezone") AT TIME ZONE 'UTC'`
      : Prisma.empty;
    const forUpdate = lock ? Prisma.sql`FOR UPDATE OF b` : Prisma.empty;
    return Prisma.sql`
      SELECT b."id" AS "bookingId", bi."id" AS "itemId"
      FROM "BookingItem" bi
      JOIN "Booking" b ON b."id" = bi."bookingId"
      JOIN "Location" l ON l."id" = b."locationId"
      WHERE bi."abonementAccountId" = ${accountId}
        AND b."deletedAt" IS NULL
        AND b."status"::text IN ('PENDING', 'CONFIRMED')
        AND bi."startAt" >= (date_trunc('day', now() AT TIME ZONE l."timezone") AT TIME ZONE l."timezone") AT TIME ZONE 'UTC'
        ${fromStart}
        ${toEnd}
        ${otherClient}
      ORDER BY b."id", bi."id"
      ${forUpdate}`;
  }

  private byBooking(rows: AbonementReleaseRow[]): Map<string, Set<string>> {
    const map = new Map<string, Set<string>>();
    for (const row of rows) {
      const items = map.get(row.bookingId) ?? new Set<string>();
      items.add(row.itemId);
      map.set(row.bookingId, items);
    }
    return map;
  }

  /** A booking that cannot be priced any more: the item costs its price list price. */
  private listPrice(
    item: Item,
  ): Prisma.BookingItemUpdateWithWhereUniqueWithoutBookingInput {
    return {
      where: { id: item.id },
      data: {
        discountTotal: new Prisma.Decimal(0),
        chargedPrice: item.listPrice,
        priceAdjustments: { deleteMany: {} },
      },
    };
  }

  private startAt(items: readonly { startAt: Date }[]): Date {
    return new Date(Math.min(...items.map((item) => item.startAt.getTime())));
  }

  private joined(values: readonly string[]): string {
    return [...new Set(values)].join(', ');
  }
}
