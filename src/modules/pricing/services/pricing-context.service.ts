import { HttpStatus, Injectable, NotFoundException } from '@nestjs/common';
import {
  BookingStatus,
  Client,
  OrderItemStatus,
  OrderItemType,
  OrderStatus,
  Prisma,
  PromotionLimitPeriod,
} from '@prisma/client';
import { actionNow } from '../../../shared/time/action-clock.js';
import { DatabaseService } from '../../../database/database.service.js';
import { AppCacheService } from '../../../shared/cache/app-cache.service.js';
import { AppException } from '../../../shared/exceptions/app.exception.js';
import { ErrorCode } from '../../../shared/validation/error-codes.enum.js';
import { BookingPricingReadService } from '../../bookings/services/read/booking-pricing-read.service.js';
import { ClientsService } from '../../clients/services/clients.service.js';
import { LocationService } from '../../location/services/location.service.js';
import { LoyaltyFacade } from '../../loyalty/loyalty.facade.js';
import { PROMOTION_USAGE_CACHE } from '../cache/promotion-usage.cache.js';
import { PriceRuleSkipReason } from '../engine/enums/price-rule-skip-reason.enum.js';
import { PromotionUsage } from '../engine/interfaces/promotion-usage.interface.js';
import { QuoteSubjectKind } from '../enums/quote-subject-kind.enum.js';
import { SubjectFactsOptions } from '../interfaces/subject-facts-options.interface.js';
import { PromotionLimitRow } from '../interfaces/promotion-limit-row.interface.js';
import { PromotionNotApplicable } from '../interfaces/promotion-not-applicable.interface.js';
import { PromotionUsageRow } from '../interfaces/promotion-usage-row.interface.js';
import { QuoteSubject } from '../interfaces/quote-subject.interface.js';
import { SubjectFacts } from '../interfaces/subject-facts.interface.js';

const SECONDS_PER_DAY = 86_400;
const PERIOD_DAYS: Record<PromotionLimitPeriod, number | null> = {
  ALL_TIME: null,
  YEAR: 365,
  MONTH: 30,
  WEEK: 7,
};
type EditedBooking = { id: string; createdAt: Date };

/**
 * Facts the price engine needs for promotions and the client discounts of a visit or a sale
 * (docs/pricing-stage4-api.md, docs/pricing-stage7-api.md): the clock, the client and how often
 * the limited promotions were used. Only PricingSession reads them, once per session. Bookings
 * and orders are both priced here, so it reads their tables directly (pricing imports neither
 * module).
 *
 * A use is a visit or a sale: a live booking with a PROMOTION layer of the rule on an item or
 * on a confirmed product line of its order, or an active sale with such a confirmed product
 * line. Drafts, voided sales and cancelled or deleted bookings do not count; a return does not
 * give the use back.
 */
@Injectable()
export class PricingContextService {
  constructor(
    private readonly db: DatabaseService,
    private readonly clients: ClientsService,
    private readonly loyalty: LoyaltyFacade,
    private readonly locations: LocationService,
    private readonly cache: AppCacheService,
    private readonly bookings: BookingPricingReadService,
  ) {}

  async facts(
    locationId: string,
    subject: QuoteSubject,
    options: SubjectFactsOptions,
  ): Promise<SubjectFacts> {
    const { brandId, timezone } =
      await this.locations.getBookingSettings(locationId, options.tx);
    const visit = subject.kind === QuoteSubjectKind.VISIT ? subject : null;
    const now =
      subject.kind === QuoteSubjectKind.SALE
        ? subject.at
        : (subject.now ?? actionNow());
    const db = options.tx ?? this.db;
    const edited = visit?.bookingId
      ? await this.editedBooking(visit.bookingId, locationId, db)
      : null;
    // In the caller's transaction: a client created by the booking being written is there.
    const client = await this.findClient(brandId, subject, options.tx);
    const limited =
      options.lock && options.tx
        ? await this.limitedPromotions(locationId, options.tx)
        : await options.snapshotLimits();
    const orderId =
      subject.kind === QuoteSubjectKind.SALE ? subject.orderId : null;
    const isNew = client
      ? client.importedAt === null &&
        !(await this.hasBookings(client, edited, db)) &&
        !(
          subject.kind === QuoteSubjectKind.SALE &&
          (await this.hasSales(client, orderId, db))
        )
      : false;
    const usage = await this.usage(
      locationId,
      limited,
      client?.id ?? null,
      visit?.visitStartAt ?? now,
      edited?.id ?? null,
      orderId,
      db,
      options.cachedUsage,
    );
    const abonements =
      visit?.abonements && client
        ? await this.loyalty.abonementsFor(brandId, client.id, {
            excludeBookingId: edited?.id ?? null,
            tx: options.tx,
          })
        : [];
    const levelDiscount = client
      ? await this.loyalty.levelDiscountFor(brandId, client.id, options.tx)
      : null;
    return {
      timezone,
      now,
      edited,
      client,
      isNew,
      usage,
      abonements,
      levelDiscount,
    };
  }

  /**
   * Locks the limited promotions of the location (FOR UPDATE) until the transaction ends.
   * Lock order: payment key, limited promotions, booking, slots, order. A transaction that will
   * fix product prices (confirmation) takes this lock before the booking and the order, so it
   * cannot deadlock with a booking edit that checks its limits.
   */
  async lockLimits(
    tx: Prisma.TransactionClient,
    locationId: string,
  ): Promise<void> {
    await this.limitedPromotions(locationId, tx);
  }

  /**
   * In the transaction that stores prices (a booking, a confirmed product line): the limited
   * promotions in use still have room once their rows are locked (a concurrent write of the
   * last use waits and then sees it). Otherwise 409 PROMOTION_NOT_APPLICABLE with
   * LIMIT_REACHED or CLIENT_LIMIT_REACHED. `visitStartAt` is the visit start, or the sale
   * moment of a sale; the own booking and order are not counted.
   */
  async assertLimitsHeld(
    tx: Prisma.TransactionClient,
    locationId: string,
    ruleIds: readonly (string | null)[],
    clientId: string | null,
    visitStartAt: Date,
    bookingId: string | null = null,
    orderId: string | null = null,
  ): Promise<void> {
    const used = new Set(ruleIds.filter((id): id is string => id !== null));
    if (used.size === 0) return;
    const limited = (await this.limitedPromotions(locationId, tx)).filter(
      (rule) => used.has(rule.id),
    );
    const usage = await this.countUses(
      limited,
      clientId,
      visitStartAt,
      bookingId,
      orderId,
      tx,
    );
    for (const rule of limited) {
      const counted = usage[rule.id] ?? { total: 0, perClient: 0 };
      const reason =
        rule.usageLimitTotal !== null && counted.total >= rule.usageLimitTotal
          ? PriceRuleSkipReason.LIMIT_REACHED
          : rule.usageLimitPerClient !== null &&
              counted.perClient >= rule.usageLimitPerClient
            ? PriceRuleSkipReason.CLIENT_LIMIT_REACHED
            : null;
      if (reason === null) continue;
      const payload: PromotionNotApplicable = {
        lineIndex: -1,
        ruleId: rule.id,
        reason,
      };
      throw new AppException(
        ErrorCode.PROMOTION_NOT_APPLICABLE,
        HttpStatus.CONFLICT,
        payload,
      );
    }
  }

  /** The total limit of the promotion is used up. */
  async isUsedUp(rule: PromotionLimitRow): Promise<boolean> {
    if (rule.usageLimitTotal === null) return false;
    const usage = await this.countUses(
      [rule],
      null,
      new Date(),
      null,
      null,
      this.db,
    );
    return usage[rule.id].total >= rule.usageLimitTotal;
  }

  /** undefined: the client is not known (no id, unknown phone gives a new client below). */
  private async findClient(
    brandId: string,
    subject: QuoteSubject,
    tx?: Prisma.TransactionClient,
  ): Promise<Client | null | undefined> {
    if (subject.clientId) {
      const client = await this.clients.findForBooking(
        brandId,
        subject.clientId,
        tx,
      );
      if (!client)
        throw new AppException(
          ErrorCode.BOOKING_CLIENT_NOT_FOUND,
          HttpStatus.NOT_FOUND,
        );
      return client;
    }
    const phone =
      subject.kind === QuoteSubjectKind.VISIT
        ? subject.phone?.trim()
        : undefined;
    if (!phone) return undefined;
    // A phone the brand does not know yet belongs to a new client.
    return this.clients.findByPhoneForBooking(brandId, phone, tx);
  }

  /** The booking being edited must be a live booking of the location, else 404. */
  private async editedBooking(
    bookingId: string,
    locationId: string,
    db: Prisma.TransactionClient,
  ): Promise<EditedBooking> {
    const booking = await this.bookings.findEditRef(bookingId, db);
    if (
      !booking ||
      booking.deletedAt !== null ||
      booking.locationId !== locationId
    )
      throw new NotFoundException('Booking not found');
    return { id: booking.id, createdAt: booking.createdAt };
  }

  /** Live bookings of the client in any location of the brand, before the edited one. */
  private async hasBookings(
    client: Client,
    edited: EditedBooking | null,
    db: Prisma.TransactionClient,
  ): Promise<boolean> {
    return this.bookings.clientHasBookings(client.id, edited, db);
  }

  /** Other active orders of the client with a confirmed product line (clients are per brand). */
  private async hasSales(
    client: Client,
    orderId: string | null,
    db: Prisma.TransactionClient,
  ): Promise<boolean> {
    const found = await db.order.findFirst({
      where: {
        clientId: client.id,
        status: OrderStatus.ACTIVE,
        ...(orderId && { id: { not: orderId } }),
        items: {
          some: {
            type: OrderItemType.PRODUCT,
            status: OrderItemStatus.CONFIRMED,
          },
        },
      },
      select: { id: true },
    });
    return found !== null;
  }

  /**
   * Live promotions of the location with a limit, locked (FOR UPDATE) until the transaction
   * ends, so two writes cannot both take the last use.
   */
  private limitedPromotions(
    locationId: string,
    tx: Prisma.TransactionClient,
  ): Promise<PromotionLimitRow[]> {
    return tx.$queryRaw<PromotionLimitRow[]>`
      SELECT "id", "usageLimitTotal", "usageLimitPerClient", "usageLimitPeriod"
      FROM "PriceRule"
      WHERE "locationId" = ${locationId}
        AND "kind" = 'PROMOTION'
        AND "archivedAt" IS NULL
        AND ("usageLimitTotal" IS NOT NULL OR "usageLimitPerClient" IS NOT NULL)
      ORDER BY "id"
      FOR UPDATE`;
  }

  /** Uses of a session: from the 30-second cache when the session only shows prices. */
  private usage(
    locationId: string,
    rules: readonly PromotionLimitRow[],
    clientId: string | null,
    at: Date,
    bookingId: string | null,
    orderId: string | null,
    db: Prisma.TransactionClient,
    cached: boolean,
  ): Promise<Record<string, PromotionUsage>> {
    const count = () =>
      this.countUses(rules, clientId, at, bookingId, orderId, db);
    if (!cached || rules.length === 0) return count();
    return this.cache.getOrLoad(
      PROMOTION_USAGE_CACHE,
      {
        locationId,
        ruleIds: rules.map((rule) => rule.id).sort(),
        clientId,
        // Without a client only the totals count, and they do not depend on the moment.
        atMs: clientId === null ? null : at.getTime(),
        bookingId,
        orderId,
      },
      count,
    );
  }

  /**
   * Uses of each limited promotion in one query: all visits and sales, and those of this
   * client within the limit period around `at` (365/30/7 days before or after; all time).
   * A visit is one use however many of its items and product lines carry the promotion. The
   * own booking and order (and the order of that booking, the booking of that order) are
   * left out.
   */
  private async countUses(
    rules: readonly PromotionLimitRow[],
    clientId: string | null,
    at: Date,
    bookingId: string | null,
    orderId: string | null,
    db: Prisma.TransactionClient,
  ): Promise<Record<string, PromotionUsage>> {
    if (rules.length === 0) return {};
    const ids = Prisma.join(rules.map((rule) => rule.id));
    const atSeconds = at.getTime() / 1000;
    const rows = await db.$queryRaw<PromotionUsageRow[]>`
      WITH uses AS (
        SELECT a."ruleId" AS "ruleId", 'B:' || b."id" AS "unit",
               b."clientId" AS "clientId", b."startAt" AS "at"
        FROM "BookingItemPriceAdjustment" a
        JOIN "BookingItem" i ON i."id" = a."bookingItemId"
        JOIN "Booking" b ON b."id" = i."bookingId"
        WHERE a."ruleId" IN (${ids})
          AND a."kind" = 'PROMOTION'
          AND b."deletedAt" IS NULL
          AND b."status" <> 'CANCELLED'
        UNION ALL
        SELECT a."ruleId",
               CASE WHEN o."bookingId" IS NULL THEN 'O:' || o."id" ELSE 'B:' || o."bookingId" END,
               COALESCE(b."clientId", o."clientId"),
               COALESCE(b."startAt", oi."confirmedAt", o."occurredAt")
        FROM "OrderItemPriceAdjustment" a
        JOIN "OrderItem" oi ON oi."id" = a."orderItemId"
        JOIN "Order" o ON o."id" = oi."orderId"
        LEFT JOIN "Booking" b ON b."id" = o."bookingId"
        WHERE a."ruleId" IN (${ids})
          AND a."kind" = 'PROMOTION'
          AND oi."type" = 'PRODUCT'
          AND oi."status" = 'CONFIRMED'
          AND o."status" = 'ACTIVE'
          AND (o."bookingId" IS NULL OR (b."deletedAt" IS NULL AND b."status" <> 'CANCELLED'))
      )
      SELECT u."ruleId" AS "ruleId",
             COUNT(DISTINCT u."unit")::int AS "total",
             (COUNT(DISTINCT u."unit") FILTER (
               WHERE u."clientId" = ${clientId ?? ''}
                 AND (
                   r."usageLimitPeriod" IS NULL
                   OR r."usageLimitPeriod" = 'ALL_TIME'
                   OR ABS(EXTRACT(EPOCH FROM u."at") - ${atSeconds}::double precision) <
                     (CASE r."usageLimitPeriod"
                       WHEN 'YEAR' THEN ${PERIOD_DAYS.YEAR}::int
                       WHEN 'MONTH' THEN ${PERIOD_DAYS.MONTH}::int
                       ELSE ${PERIOD_DAYS.WEEK}::int END) * ${SECONDS_PER_DAY}::int
                 )
             ))::int AS "perClient"
      FROM uses u
      JOIN "PriceRule" r ON r."id" = u."ruleId"
      WHERE u."unit" NOT IN (
        ${'B:' + (bookingId ?? '')},
        ${'O:' + (orderId ?? '')},
        COALESCE((SELECT 'B:' || "bookingId" FROM "Order" WHERE "id" = ${orderId ?? ''}), '')
      )
      GROUP BY u."ruleId"`;
    const byRule = new Map(rows.map((row) => [row.ruleId, row]));
    const usage: Record<string, PromotionUsage> = {};
    for (const rule of rules) {
      const row = byRule.get(rule.id);
      usage[rule.id] = {
        total: row?.total ?? 0,
        perClient: clientId === null ? 0 : (row?.perClient ?? 0),
      };
    }
    return usage;
  }
}
