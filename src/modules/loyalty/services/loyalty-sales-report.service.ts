import { Injectable } from '@nestjs/common';
import {
  LoyaltyAccountStatus,
  OrderStatus,
  Prisma,
} from '@prisma/client';
import { DatabaseService } from '../../../database/database.service.js';
import { activeLocationSql } from '../../../shared/database/fragments/active-business.sql.js';
import { MoneyUtils } from '../../../shared/money/money.utils.js';
import { LoyaltyAccountType } from '../enums/loyalty-account-type.enum.js';
import { LoyaltyEntryKind } from '../enums/loyalty-entry-kind.enum.js';
import { CertificateLedgerRange } from '../interfaces/certificate-ledger-range.interface.js';
import { LoyaltySalesStats } from '../interfaces/loyalty-sales-stats.interface.js';
import { LoyaltyWeekRow } from '../interfaces/loyalty-week-row.interface.js';
import { ABONEMENT_REDEEMED_KINDS } from '../rules/certificate-movement.rules.js';

/** Naive UTC `timestamp` columns are compared with UTC bounds as timestamps. */
function utc(moment: Date): Prisma.Sql {
  return Prisma.sql`${moment}::timestamptz AT TIME ZONE 'UTC'`;
}

const CERTIFICATE_REDEEMED_KINDS = [
  LoyaltyEntryKind.REDEEM,
  LoyaltyEntryKind.REDEEM_REVERSAL,
  LoyaltyEntryKind.REFUND,
];

/** Money of a journal line: certificate amount, abonement value. */
const LINE_MONEY = Prisma.sql`CASE WHEN a."type"::text = ${LoyaltyAccountType.CERTIFICATE} THEN e."amount" ELSE COALESCE(e."value", 0) END`;

/**
 * The sales side of the loyalty report of a location: how many certificates and abonements were
 * sold, the popular nominal and template, the visits left and the sold and redeemed money by week.
 * Counts and sums follow the movement: a sale voided as a whole is in none of them.
 */
@Injectable()
export class LoyaltySalesReportService {
  constructor(private readonly db: DatabaseService) {}

  async salesStats(range: CertificateLedgerRange): Promise<LoyaltySalesStats> {
    const [sold, nominals, templates, left] = await Promise.all([
      this.soldTotals(range),
      this.popularNominal(range),
      this.popularTemplate(range),
      this.visitsLeft(range.locationId),
    ]);
    const totals = (type: LoyaltyAccountType) =>
      sold.find((row) => row.type === type);
    const certificates = totals(LoyaltyAccountType.CERTIFICATE);
    const abonements = totals(LoyaltyAccountType.ABONEMENT);
    return {
      certificates: {
        soldCount: Number(certificates?.count ?? 0),
        soldAmount: MoneyUtils.decimal(certificates?.amount),
        popularNominal: nominals,
      },
      abonements: {
        soldCount: Number(abonements?.count ?? 0),
        soldAmount: MoneyUtils.decimal(abonements?.amount),
        popularTemplate: templates,
        visitsLeft: left.visits,
        clientsWithVisitsLeft: left.clients,
      },
    };
  }

  /** Sold (sale location) and redeemed (where it was taken) money per week of the zone. */
  async weekly(
    range: CertificateLedgerRange,
    timezone: string,
  ): Promise<LoyaltyWeekRow[]> {
    const rows = await this.db.$queryRaw<
      Array<{ bucket: Date; part: string; amount: string }>
    >(Prisma.sql`
      WITH parts AS (
        SELECT 'SOLD' AS part, e."occurredAt" AS at, ${LINE_MONEY} AS amount
        FROM "LoyaltyEntry" e
        JOIN "LoyaltyAccount" a ON a."id" = e."accountId"
        JOIN "Order" sale ON sale."id" = a."orderId"
        WHERE a."soldLocationId" = ${range.locationId}
          AND ${activeLocationSql(Prisma.sql`a."soldLocationId"`)}
          AND e."kind"::text = ${LoyaltyEntryKind.ISSUE}
          AND sale."status"::text = ${OrderStatus.ACTIVE}
          AND e."occurredAt" >= ${utc(range.from)}
          AND e."occurredAt" < ${utc(range.to)}
        UNION ALL
        SELECT 'REDEEMED', e."occurredAt", -(${LINE_MONEY})
        FROM "LoyaltyEntry" e
        JOIN "LoyaltyAccount" a ON a."id" = e."accountId"
        WHERE e."locationId" = ${range.locationId}
          AND ${activeLocationSql(Prisma.sql`e."locationId"`)}
          AND (
            (a."type"::text = ${LoyaltyAccountType.CERTIFICATE}
              AND e."kind"::text IN (${Prisma.join(CERTIFICATE_REDEEMED_KINDS)}))
            OR (a."type"::text = ${LoyaltyAccountType.ABONEMENT}
              AND e."kind"::text IN (${Prisma.join(ABONEMENT_REDEEMED_KINDS)}))
          )
          AND e."occurredAt" >= ${utc(range.from)}
          AND e."occurredAt" < ${utc(range.to)}
      )
      SELECT (date_trunc('week', (at AT TIME ZONE 'UTC') AT TIME ZONE ${timezone})) AT TIME ZONE ${timezone} AS bucket,
             part,
             COALESCE(SUM(amount), 0)::text AS amount
      FROM parts
      GROUP BY 1, part
      ORDER BY 1 ASC
    `);
    const byBucket = new Map<number, LoyaltyWeekRow>();
    for (const row of rows) {
      const time = new Date(row.bucket).getTime();
      const week = byBucket.get(time) ?? {
        bucket: new Date(time),
        sold: MoneyUtils.decimal(0),
        redeemed: MoneyUtils.decimal(0),
      };
      const amount = MoneyUtils.decimal(row.amount);
      if (row.part === 'SOLD') week.sold = week.sold.plus(amount);
      else week.redeemed = week.redeemed.plus(amount);
      byBucket.set(time, week);
    }
    return [...byBucket.values()];
  }

  private soldTotals(
    range: CertificateLedgerRange,
  ): Promise<Array<{ type: string; count: bigint; amount: string }>> {
    return this.db.$queryRaw(Prisma.sql`
      SELECT a."type"::text AS type,
             COUNT(*)::bigint AS count,
             COALESCE(SUM(${LINE_MONEY}), 0)::text AS amount
      FROM "LoyaltyEntry" e
      JOIN "LoyaltyAccount" a ON a."id" = e."accountId"
      JOIN "Order" sale ON sale."id" = a."orderId"
      WHERE a."soldLocationId" = ${range.locationId}
        AND ${activeLocationSql(Prisma.sql`a."soldLocationId"`)}
        AND e."kind"::text = ${LoyaltyEntryKind.ISSUE}
        AND sale."status"::text = ${OrderStatus.ACTIVE}
        AND e."occurredAt" >= ${utc(range.from)}
        AND e."occurredAt" < ${utc(range.to)}
      GROUP BY a."type"
    `);
  }

  private async popularNominal(
    range: CertificateLedgerRange,
  ): Promise<LoyaltySalesStats['certificates']['popularNominal']> {
    const rows = await this.db.$queryRaw<
      Array<{ amount: string; count: bigint }>
    >(Prisma.sql`
      SELECT e."amount"::text AS amount, COUNT(*)::bigint AS count
      FROM "LoyaltyEntry" e
      JOIN "LoyaltyAccount" a ON a."id" = e."accountId"
      JOIN "Order" sale ON sale."id" = a."orderId"
      WHERE a."soldLocationId" = ${range.locationId}
        AND ${activeLocationSql(Prisma.sql`a."soldLocationId"`)}
        AND a."type"::text = ${LoyaltyAccountType.CERTIFICATE}
        AND e."kind"::text = ${LoyaltyEntryKind.ISSUE}
        AND sale."status"::text = ${OrderStatus.ACTIVE}
        AND e."occurredAt" >= ${utc(range.from)}
        AND e."occurredAt" < ${utc(range.to)}
      GROUP BY e."amount"
      ORDER BY COUNT(*) DESC, e."amount" DESC
      LIMIT 1
    `);
    const top = rows[0];
    return top
      ? { amount: MoneyUtils.decimal(top.amount), count: Number(top.count) }
      : null;
  }

  private async popularTemplate(
    range: CertificateLedgerRange,
  ): Promise<LoyaltySalesStats['abonements']['popularTemplate']> {
    const rows = await this.db.$queryRaw<
      Array<{ name: string; count: bigint }>
    >(Prisma.sql`
      SELECT COALESCE(a."name", '') AS name, COUNT(*)::bigint AS count
      FROM "LoyaltyEntry" e
      JOIN "LoyaltyAccount" a ON a."id" = e."accountId"
      JOIN "Order" sale ON sale."id" = a."orderId"
      WHERE a."soldLocationId" = ${range.locationId}
        AND ${activeLocationSql(Prisma.sql`a."soldLocationId"`)}
        AND a."type"::text = ${LoyaltyAccountType.ABONEMENT}
        AND e."kind"::text = ${LoyaltyEntryKind.ISSUE}
        AND sale."status"::text = ${OrderStatus.ACTIVE}
        AND e."occurredAt" >= ${utc(range.from)}
        AND e."occurredAt" < ${utc(range.to)}
      GROUP BY a."name"
      ORDER BY COUNT(*) DESC, a."name" ASC
      LIMIT 1
    `);
    const top = rows[0];
    return top && top.name
      ? { name: top.name, count: Number(top.count) }
      : null;
  }

  private async visitsLeft(
    locationId: string,
  ): Promise<{ visits: Prisma.Decimal; clients: number }> {
    const rows = await this.db.$queryRaw<
      Array<{ visits: string; clients: bigint }>
    >(Prisma.sql`
      SELECT COALESCE(SUM(a."balance"), 0)::text AS visits,
             COUNT(DISTINCT a."clientId")::bigint AS clients
      FROM "LoyaltyAccount" a
      WHERE a."soldLocationId" = ${locationId}
        AND ${activeLocationSql(Prisma.sql`a."soldLocationId"`)}
        AND a."type"::text = ${LoyaltyAccountType.ABONEMENT}
        AND a."status"::text = ${LoyaltyAccountStatus.ACTIVE}
        AND a."balance" > 0
    `);
    return {
      visits: MoneyUtils.decimal(rows[0]?.visits),
      clients: Number(rows[0]?.clients ?? 0),
    };
  }
}
