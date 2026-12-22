import { Injectable } from '@nestjs/common';
import {
  OrderItemStatus,
  OrderItemType,
  OrderStatus,
  LoyaltyAccountStatus,
  Prisma,
} from '@prisma/client';
import { DatabaseService } from '../../../database/database.service.js';
import { activeLocationSql } from '../../../shared/database/fragments/active-business.sql.js';
import { ACTIVE_BRAND_WHERE } from '../../../shared/database/fragments/active-business.where.js';
import { MoneyUtils } from '../../../shared/money/money.utils.js';
import { TimeUtils } from '../../../shared/time/time.utils.js';
import { SeriesGranularity } from '../../dashboard/enums/series-granularity.enum.js';
import { CertificateRevenuePart } from '../enums/certificate-revenue-part.enum.js';
import { LoyaltyAccountType } from '../enums/loyalty-account-type.enum.js';
import { LoyaltyEntryKind } from '../enums/loyalty-entry-kind.enum.js';
import { CertificateLedgerRange } from '../interfaces/certificate-ledger-range.interface.js';
import { CertificateMovementRow } from '../interfaces/certificate-movement-row.interface.js';
import { CertificateMovement } from '../interfaces/certificate-movement.interface.js';
import { CertificateRedeemedHere } from '../interfaces/certificate-redeemed-here.interface.js';
import { CertificateRevenuePartRow } from '../interfaces/certificate-revenue-part-row.interface.js';
import { CertificateRevenueSeriesRange } from '../interfaces/certificate-revenue-series-range.interface.js';
import { CertificateRevenueSeriesRow } from '../interfaces/certificate-revenue-series-row.interface.js';
import { LoyaltyRevenueByType } from '../interfaces/loyalty-revenue-by-type.interface.js';
import { VoidRefunds } from '../interfaces/void-refunds.interface.js';
import { LoyaltyExpiringCounts } from '../interfaces/loyalty-expiring-counts.interface.js';
import { AbonementRedeemedHere } from '../interfaces/abonement-redeemed-here.interface.js';
import {
  ABONEMENT_REDEEMED_KINDS,
  abonementMovement,
  certificateMovement,
} from '../rules/certificate-movement.rules.js';
import { certificateRevenue, loyaltyRevenueByType } from '../rules/certificate-revenue.rules.js';
import { certificateToday } from '../rules/certificate-validity.rules.js';

/** Naive UTC `timestamp` columns are compared with UTC bounds as timestamps. */
function utc(moment: Date): Prisma.Sql {
  return Prisma.sql`${moment}::timestamptz AT TIME ZONE 'UTC'`;
}

/**
 * Reports over the certificate and abonement journal for «Аналитика» and the revenue of the
 * dashboard (docs/loyalty-stage1-api.md and docs/loyalty-stage3-api.md, section 10). Reads only:
 * every sum is of lines already written.
 */
@Injectable()
export class LoyaltyAnalyticsService {
  constructor(private readonly db: DatabaseService) {}

  async expiringCounts(brandId: string, now = new Date()): Promise<LoyaltyExpiringCounts> {
    const accounts = await this.db.loyaltyAccount.findMany({
      where: {
        brandId,
        brand: ACTIVE_BRAND_WHERE,
        status: LoyaltyAccountStatus.ACTIVE,
        validUntil: { not: null },
      },
      select: { type: true, validUntil: true, timezone: true },
    });
    let certificates = 0;
    let abonements = 0;
    for (const account of accounts) {
      if (!account.validUntil || !account.timezone) continue;
      const limit = TimeUtils.dateOnly(
        TimeUtils.addDaysStr(certificateToday(now, account.timezone), 14),
      );
      if (account.validUntil > limit) continue;
      if (account.type === LoyaltyAccountType.CERTIFICATE) certificates++;
      if (account.type === LoyaltyAccountType.ABONEMENT) abonements++;
    }
    return { certificates, abonements };
  }

  /**
   * The certificates sold at the location: balance at the borders and what moved in between.
   * A sale voided as a whole is in no column: its ISSUE and VOID drop out as a pair (its order
   * is VOIDED; a certificate voided by hand stays in the order and splits into «refunded» and
   * «voided»).
   */
  async movement(
    range: CertificateLedgerRange,
    client: Prisma.TransactionClient = this.db,
  ): Promise<CertificateMovement> {
    const [rows, refunds] = await Promise.all([
      this.movementRows(range, LoyaltyAccountType.CERTIFICATE, 'amount', client),
      this.voidRefunds(range, LoyaltyAccountType.CERTIFICATE, 'amount', client),
    ]);
    return certificateMovement(rows, refunds);
  }

  /**
   * The abonements sold at the location in money: `LoyaltyEntry.value` of their lines, the
   * same columns and the same rule for a sale voided as a whole.
   */
  async abonementMovement(
    range: CertificateLedgerRange,
    client: Prisma.TransactionClient = this.db,
  ): Promise<CertificateMovement> {
    const [rows, refunds] = await Promise.all([
      this.movementRows(range, LoyaltyAccountType.ABONEMENT, 'value', client),
      this.voidRefunds(range, LoyaltyAccountType.ABONEMENT, 'value', client),
    ]);
    return abonementMovement(rows, refunds);
  }

  /**
   * Money paid back at the voids of the period of the accounts sold at the location, per account:
   * all of it and the part that closed what the account had left (its VOID lines).
   */
  private async voidRefunds(
    range: CertificateLedgerRange,
    type: LoyaltyAccountType,
    column: 'amount' | 'value',
    client: Prisma.TransactionClient,
  ): Promise<VoidRefunds> {
    const sum = Prisma.raw(`e."${column}"`);
    const [row] = await client.$queryRaw<Array<{ closed: string; money: string }>>(Prisma.sql`
      SELECT COALESCE(SUM(LEAST(v.refund, v."balanceLeft")), 0)::text AS closed,
             COALESCE(SUM(v.refund), 0)::text AS money
      FROM (
        SELECT SUM(e."refundAmount") AS refund, -SUM(${sum}) AS "balanceLeft"
        FROM "LoyaltyEntry" e
        JOIN "LoyaltyAccount" a ON a."id" = e."accountId"
        JOIN "Order" sale ON sale."id" = a."orderId"
        WHERE a."soldLocationId" = ${range.locationId}
          AND ${activeLocationSql(Prisma.sql`a."soldLocationId"`)}
          AND a."type"::text = ${type}
          AND sale."status"::text = ${OrderStatus.ACTIVE}
          AND e."kind"::text = ${LoyaltyEntryKind.VOID}
          AND e."occurredAt" >= ${utc(range.from)}
          AND e."occurredAt" < ${utc(range.to)}
        GROUP BY e."accountId"
        HAVING SUM(e."refundAmount") IS NOT NULL
      ) v
    `);
    return {
      closed: MoneyUtils.decimal(row?.closed),
      money: MoneyUtils.decimal(row?.money),
    };
  }

  private async movementRows(
    range: CertificateLedgerRange,
    type: LoyaltyAccountType,
    column: 'amount' | 'value',
    client: Prisma.TransactionClient,
  ): Promise<CertificateMovementRow[]> {
    const sum = Prisma.raw(`e."${column}"`);
    const rows = await client.$queryRaw<
      Array<{ kind: LoyaltyEntryKind; before: string; within: string }>
    >(Prisma.sql`
      SELECT e."kind"::text AS kind,
             COALESCE(SUM(${sum}) FILTER (
               WHERE e."occurredAt" < ${utc(range.from)}
             ), 0)::text AS "before",
             COALESCE(SUM(${sum}) FILTER (
               WHERE e."occurredAt" >= ${utc(range.from)}
                 AND e."occurredAt" < ${utc(range.to)}
             ), 0)::text AS "within"
      FROM "LoyaltyEntry" e
      JOIN "LoyaltyAccount" a ON a."id" = e."accountId"
      JOIN "Order" sale ON sale."id" = a."orderId"
      WHERE a."soldLocationId" = ${range.locationId}
        AND ${activeLocationSql(Prisma.sql`a."soldLocationId"`)}
        AND a."type"::text = ${type}
        AND sale."status"::text = ${OrderStatus.ACTIVE}
      GROUP BY e."kind"
    `);
    return rows.map((row) => ({
      kind: row.kind,
      before: MoneyUtils.decimal(row.before),
      within: MoneyUtils.decimal(row.within),
    }));
  }

  /**
   * Paid by certificates at the location in the period, whoever sold them: REDEEM minus
   * REDEEM_REVERSAL minus REFUND. `paymentsCount` counts the period's REDEEM lines whose
   * payment was not reversed.
   */
  async redeemedHere(
    range: CertificateLedgerRange,
    client: Prisma.TransactionClient = this.db,
    type: typeof LoyaltyAccountType.CERTIFICATE | typeof LoyaltyAccountType.BONUS = LoyaltyAccountType.CERTIFICATE,
  ): Promise<CertificateRedeemedHere> {
    const rows = await client.$queryRaw<
      Array<{ amount: string; paymentsCount: bigint }>
    >(Prisma.sql`
      SELECT COALESCE(-SUM(e."amount"), 0)::text AS amount,
             COUNT(*) FILTER (
               WHERE e."kind"::text = ${LoyaltyEntryKind.REDEEM}
                 AND NOT EXISTS (
                   SELECT 1 FROM "LoyaltyEntry" reversal
                   WHERE reversal."paymentId" = e."paymentId"
                     AND reversal."kind"::text = ${LoyaltyEntryKind.REDEEM_REVERSAL}
                 )
             )::bigint AS "paymentsCount"
      FROM "LoyaltyEntry" e
      JOIN "LoyaltyAccount" a ON a."id" = e."accountId"
      WHERE e."locationId" = ${range.locationId}
        AND ${activeLocationSql(Prisma.sql`e."locationId"`)}
        AND a."type"::text = ${type}
        AND e."kind"::text IN (${Prisma.join([
          LoyaltyEntryKind.REDEEM,
          LoyaltyEntryKind.REDEEM_REVERSAL,
          LoyaltyEntryKind.REFUND,
        ])})
        AND e."occurredAt" >= ${utc(range.from)}
        AND e."occurredAt" < ${utc(range.to)}
    `);
    return {
      amount: MoneyUtils.decimal(rows[0]?.amount),
      paymentsCount: Number(rows[0]?.paymentsCount ?? 0),
    };
  }

  /**
   * Bonuses earned for the purchases of the location in the period: EARN lines net, by the
   * moment of each line (docs/loyalty-stage2-api.md, section 13).
   */
  async bonusEarnedHere(
    range: CertificateLedgerRange,
    client: Prisma.TransactionClient = this.db,
  ): Promise<number> {
    const rows = await client.$queryRaw<Array<{ amount: string }>>(Prisma.sql`
      SELECT COALESCE(SUM(e."amount"), 0)::text AS amount
      FROM "LoyaltyEntry" e
      JOIN "LoyaltyPurchase" p ON p."id" = e."purchaseId"
      WHERE p."locationId" = ${range.locationId}
        AND ${activeLocationSql(Prisma.sql`p."locationId"`)}
        AND e."kind"::text = ${LoyaltyEntryKind.EARN}
        AND e."occurredAt" >= ${utc(range.from)}
        AND e."occurredAt" < ${utc(range.to)}
    `);
    return Number(rows[0]?.amount ?? 0);
  }

  /**
   * Visits taken from abonements at the location in the period, any abonement: VISIT -
   * VISIT_REVERSAL, and WRITE_OFF by hand. `value` is their money.
   */
  async abonementRedeemedHere(
    range: CertificateLedgerRange,
    client: Prisma.TransactionClient = this.db,
  ): Promise<AbonementRedeemedHere> {
    const rows = await client.$queryRaw<Array<{ value: string; visits: string }>>(
      Prisma.sql`
        SELECT COALESCE(-SUM(e."value"), 0)::text AS value,
               COALESCE(-SUM(e."amount"), 0)::text AS visits
        FROM "LoyaltyEntry" e
        JOIN "LoyaltyAccount" a ON a."id" = e."accountId"
        WHERE e."locationId" = ${range.locationId}
          AND ${activeLocationSql(Prisma.sql`e."locationId"`)}
          AND a."type"::text = ${LoyaltyAccountType.ABONEMENT}
          AND e."kind"::text IN (${Prisma.join(ABONEMENT_REDEEMED_KINDS)})
          AND e."occurredAt" >= ${utc(range.from)}
          AND e."occurredAt" < ${utc(range.to)}
      `,
    );
    return {
      value: MoneyUtils.decimal(rows[0]?.value),
      visits: Number(rows[0]?.visits ?? 0),
    };
  }

  /**
   * The loyalty adjustment of the dashboard revenue of the location in the period: certificate
   * and abonement sales - certificate and bonus payments - money paid back at a void. Negative when more
   * was redeemed than sold. A visit paid by an abonement is no revenue: the sale was.
   */
  async revenue(
    range: CertificateLedgerRange,
    client: Prisma.TransactionClient = this.db,
  ): Promise<Prisma.Decimal> {
    const rows = await client.$queryRaw<
      Array<{ part: CertificateRevenuePart; amount: string }>
    >(Prisma.sql`
      WITH parts AS (${this.partsSql(range)})
      SELECT part, COALESCE(SUM(amount), 0)::text AS amount
      FROM parts
      GROUP BY part
    `);
    return certificateRevenue(
      rows.map((row) => ({
        part: row.part,
        amount: MoneyUtils.decimal(row.amount),
      })),
    );
  }

  /**
   * The adjustment and, by type, the sales it is made of: sold minus the money paid back at a
   * void. Both from the same parts, so the revenue rows by kind always add up to the revenue.
   */
  async revenueByType(
    range: CertificateLedgerRange,
    client: Prisma.TransactionClient = this.db,
  ): Promise<LoyaltyRevenueByType> {
    const rows = await client.$queryRaw<
      Array<{ part: CertificateRevenuePart; type: LoyaltyAccountType; amount: string }>
    >(Prisma.sql`
      WITH parts AS (${this.partsSql(range)})
      SELECT part, type, COALESCE(SUM(amount), 0)::text AS amount
      FROM parts
      GROUP BY part, type
    `);
    return loyaltyRevenueByType(
      rows.map((row) => ({
        part: row.part,
        type: row.type,
        amount: MoneyUtils.decimal(row.amount),
      })),
    );
  }

  /** The same adjustment per bucket of the dashboard series; buckets without movement are absent. */
  async revenueSeries(
    range: CertificateRevenueSeriesRange,
    client: Prisma.TransactionClient = this.db,
  ): Promise<CertificateRevenueSeriesRow[]> {
    const bucket = this.bucketSql(range.granularity, range.timezone);
    const rows = await client.$queryRaw<
      Array<{ bucket: Date; part: CertificateRevenuePart; amount: string }>
    >(Prisma.sql`
      WITH parts AS (${this.partsSql(range)})
      SELECT ${bucket} AS bucket, part, COALESCE(SUM(amount), 0)::text AS amount
      FROM parts
      GROUP BY 1, part
      ORDER BY 1 ASC
    `);
    const byBucket = new Map<number, CertificateRevenuePartRow[]>();
    for (const row of rows) {
      const time = new Date(row.bucket).getTime();
      const parts = byBucket.get(time) ?? [];
      parts.push({ part: row.part, amount: MoneyUtils.decimal(row.amount) });
      byBucket.set(time, parts);
    }
    return [...byBucket].map(([time, parts]) => ({
      bucket: new Date(time),
      revenue: certificateRevenue(parts),
    }));
  }

  /**
   * Unsigned rows `(part, type, at, amount)` of the three parts of the adjustment, by the moment
   * each    * happened (`occurredAt`):
   *  - SALE: ISSUE lines of the location; a sale voided as a whole (its order VOIDED) is not revenue.
   *  - REDEEMED: active CERTIFICATE and BONUS payment records minus their active refunds (the
   *    journal records, so a replaced or cancelled payment is gone from the period it was in).
   *    Bonuses are no revenue (docs/loyalty-stage2-api.md, section 13), like certificate redemptions.
   *  - SALE also: CONFIRMED ABONEMENT lines of the sales of the location, by the `occurredAt` of the line.
   *  - VOID_REFUND: `refundAmount` of the VOID lines of certificates and abonements sold at the location, by
   *    the line date: money paid back at a void, the same with payment tracking on or off. REFUND
   *    operations of the payment journal are not read: they only serve the cash register check.
   */
  private partsSql(range: CertificateLedgerRange): Prisma.Sql {
    return Prisma.sql`
      SELECT ${CertificateRevenuePart.SALE}::text AS part,
             ${LoyaltyAccountType.CERTIFICATE}::text AS type,
             e."occurredAt" AS at,
             e."amount" AS amount
      FROM "LoyaltyEntry" e
      JOIN "LoyaltyAccount" a ON a."id" = e."accountId"
      JOIN "Order" sale ON sale."id" = a."orderId"
      WHERE e."locationId" = ${range.locationId}
        AND ${activeLocationSql(Prisma.sql`e."locationId"`)}
        AND e."kind"::text = ${LoyaltyEntryKind.ISSUE}
        AND a."type"::text = ${LoyaltyAccountType.CERTIFICATE}
        AND sale."status"::text = ${OrderStatus.ACTIVE}
        AND e."occurredAt" >= ${utc(range.from)}
        AND e."occurredAt" < ${utc(range.to)}
      UNION ALL
      SELECT ${CertificateRevenuePart.SALE}::text,
             ${LoyaltyAccountType.ABONEMENT}::text,
             i."occurredAt",
             i."lineTotal"
      FROM "OrderItem" i
      JOIN "Order" sale ON sale."id" = i."orderId"
      WHERE sale."locationId" = ${range.locationId}
        AND ${activeLocationSql(Prisma.sql`sale."locationId"`)}
        AND i."type"::text = ${OrderItemType.ABONEMENT}
        AND i."status"::text = ${OrderItemStatus.CONFIRMED}
        AND sale."status"::text = ${OrderStatus.ACTIVE}
        AND i."occurredAt" >= ${utc(range.from)}
        AND i."occurredAt" < ${utc(range.to)}
      UNION ALL
      SELECT ${CertificateRevenuePart.REDEEMED}::text,
             ${LoyaltyAccountType.CERTIFICATE}::text,
             p."occurredAt",
             CASE WHEN p."type"::text = 'PAYMENT' THEN p."amount" ELSE -p."amount" END
      FROM "Payment" p
      WHERE p."locationId" = ${range.locationId}
        AND ${activeLocationSql(Prisma.sql`p."locationId"`)}
        AND p."method"::text IN ('CERTIFICATE', 'BONUS')
        AND p."voidedAt" IS NULL
        AND p."occurredAt" >= ${utc(range.from)}
        AND p."occurredAt" < ${utc(range.to)}
      UNION ALL
      SELECT ${CertificateRevenuePart.VOID_REFUND}::text,
             a."type"::text,
             e."occurredAt",
             e."refundAmount"
      FROM "LoyaltyEntry" e
      JOIN "LoyaltyAccount" a ON a."id" = e."accountId"
      JOIN "Order" sale ON sale."id" = a."orderId"
      WHERE a."soldLocationId" = ${range.locationId}
        AND ${activeLocationSql(Prisma.sql`a."soldLocationId"`)}
        AND e."kind"::text = ${LoyaltyEntryKind.VOID}
        AND e."refundAmount" IS NOT NULL
        AND a."type"::text IN (${Prisma.join([
          LoyaltyAccountType.CERTIFICATE,
          LoyaltyAccountType.ABONEMENT,
        ])})
        AND sale."status"::text = ${OrderStatus.ACTIVE}
        AND e."occurredAt" >= ${utc(range.from)}
        AND e."occurredAt" < ${utc(range.to)}
    `;
  }

  private bucketSql(
    granularity: SeriesGranularity,
    timezone: string,
  ): Prisma.Sql {
    const unit = Prisma.raw(`'${this.truncUnit(granularity)}'`);
    return Prisma.sql`(date_trunc(${unit}, (at AT TIME ZONE 'UTC') AT TIME ZONE ${timezone})) AT TIME ZONE ${timezone}`;
  }

  private truncUnit(granularity: SeriesGranularity): string {
    switch (granularity) {
      case SeriesGranularity.HOUR:
        return 'hour';
      case SeriesGranularity.DAY:
        return 'day';
      case SeriesGranularity.WEEK:
        return 'week';
      case SeriesGranularity.MONTH:
        return 'month';
      default: {
        const exhaustive: never = granularity;
        throw new Error(`Unhandled series granularity: ${exhaustive}`);
      }
    }
  }
}
