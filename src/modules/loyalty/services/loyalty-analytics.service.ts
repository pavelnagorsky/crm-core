import { Injectable } from '@nestjs/common';
import { OrderStatus, Prisma } from '@prisma/client';
import { DatabaseService } from '../../../database/database.service.js';
import { activeLocationSql } from '../../../shared/database/active-business.sql.js';
import { MoneyUtils } from '../../../shared/money/money.utils.js';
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
import { certificateMovement } from '../rules/certificate-movement.rules.js';
import { certificateRevenue } from '../rules/certificate-revenue.rules.js';

/** Naive UTC `timestamp` columns are compared with UTC bounds as timestamps. */
function utc(moment: Date): Prisma.Sql {
  return Prisma.sql`${moment}::timestamptz AT TIME ZONE 'UTC'`;
}

/**
 * Reports over the certificate journal for «Аналитика» and the revenue of the dashboard
 * (docs/loyalty-stage1-api.md, section 10). Reads only: every sum is of lines already written.
 */
@Injectable()
export class LoyaltyAnalyticsService {
  constructor(private readonly db: DatabaseService) {}

  /**
   * The certificates sold at the location: balance at the borders and what moved in between.
   * A sale voided as a whole is in no column: its ISSUE and VOID drop out as a pair (its order
   * is VOIDED; a certificate voided by hand stays in the order and in the «voided» column).
   */
  async movement(
    range: CertificateLedgerRange,
    client: Prisma.TransactionClient = this.db,
  ): Promise<CertificateMovement> {
    const rows = await client.$queryRaw<
      Array<{ kind: LoyaltyEntryKind; before: string; within: string }>
    >(Prisma.sql`
      SELECT e."kind"::text AS kind,
             COALESCE(SUM(e."amount") FILTER (
               WHERE e."occurredAt" < ${utc(range.from)}
             ), 0)::text AS "before",
             COALESCE(SUM(e."amount") FILTER (
               WHERE e."occurredAt" >= ${utc(range.from)}
                 AND e."occurredAt" < ${utc(range.to)}
             ), 0)::text AS "within"
      FROM "LoyaltyEntry" e
      JOIN "LoyaltyAccount" a ON a."id" = e."accountId"
      JOIN "Order" sale ON sale."id" = a."orderId"
      WHERE a."soldLocationId" = ${range.locationId}
        AND ${activeLocationSql(Prisma.sql`a."soldLocationId"`)}
        AND a."type"::text = ${LoyaltyAccountType.CERTIFICATE}
        AND sale."status"::text = ${OrderStatus.ACTIVE}
      GROUP BY e."kind"
    `);
    const movementRows: CertificateMovementRow[] = rows.map((row) => ({
      kind: row.kind,
      before: MoneyUtils.decimal(row.before),
      within: MoneyUtils.decimal(row.within),
    }));
    return certificateMovement(movementRows);
  }

  /**
   * Paid by certificates at the location in the period, whoever sold them: REDEEM minus
   * REDEEM_REVERSAL minus REFUND. `paymentsCount` counts the period's REDEEM lines whose
   * payment was not reversed.
   */
  async redeemedHere(
    range: CertificateLedgerRange,
    client: Prisma.TransactionClient = this.db,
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
        AND a."type"::text = ${LoyaltyAccountType.CERTIFICATE}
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
   * The certificate adjustment of the dashboard revenue of the location in the period:
   * sales - redemptions - money paid back at a void. Negative when more was redeemed than sold.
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
   * Unsigned rows `(part, at, amount)` of the three parts of the adjustment, by the moment each
   * happened (`occurredAt`):
   *  - SALE: ISSUE lines of the location; a sale voided as a whole (its order VOIDED) is not revenue.
   *  - REDEEMED: active CERTIFICATE payment records minus active refunds to certificates (the
   *    journal records, so a replaced or cancelled payment is gone from the period it was in).
   *  - VOID_REFUND: active CASH and CARD refunds, not of a product return, on a sale order that
   *    has a certificate voided by hand: money paid back for it.
   */
  private partsSql(range: CertificateLedgerRange): Prisma.Sql {
    return Prisma.sql`
      SELECT ${CertificateRevenuePart.SALE}::text AS part,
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
      SELECT ${CertificateRevenuePart.REDEEMED}::text,
             p."occurredAt",
             CASE WHEN p."type"::text = 'PAYMENT' THEN p."amount" ELSE -p."amount" END
      FROM "Payment" p
      WHERE p."locationId" = ${range.locationId}
        AND ${activeLocationSql(Prisma.sql`p."locationId"`)}
        AND p."method"::text = 'CERTIFICATE'
        AND p."voidedAt" IS NULL
        AND p."occurredAt" >= ${utc(range.from)}
        AND p."occurredAt" < ${utc(range.to)}
      UNION ALL
      SELECT ${CertificateRevenuePart.VOID_REFUND}::text,
             p."occurredAt",
             p."amount"
      FROM "Payment" p
      JOIN "PaymentOperation" operation ON operation."id" = p."operationId"
      JOIN "Order" sale ON sale."id" = p."orderId"
      WHERE p."locationId" = ${range.locationId}
        AND ${activeLocationSql(Prisma.sql`p."locationId"`)}
        AND p."type"::text = 'REFUND'
        AND p."method"::text IN ('CASH', 'CARD')
        AND p."voidedAt" IS NULL
        AND operation."orderReturnId" IS NULL
        AND sale."status"::text = ${OrderStatus.ACTIVE}
        AND EXISTS (
          SELECT 1 FROM "LoyaltyAccount" voided
          WHERE voided."orderId" = p."orderId"
            AND voided."type"::text = ${LoyaltyAccountType.CERTIFICATE}
            AND voided."status"::text = 'VOIDED'
        )
        AND p."occurredAt" >= ${utc(range.from)}
        AND p."occurredAt" < ${utc(range.to)}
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
