import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { DatabaseService } from '../../../database/database.service.js';
import { MoneyUtils } from '../../../shared/money/money.utils.js';
import { PricingAbonementEntry } from '../../pricing/engine/interfaces/pricing-abonement-entry.interface.js';
import { ValidityUnit } from '../enums/validity-unit.enum.js';
import { AbonementCoverageRow } from '../interfaces/abonement-coverage-row.interface.js';
import { AbonementsForOptions } from '../interfaces/abonements-for-options.interface.js';
import { validUntilFrom } from '../rules/certificate-validity.rules.js';

/**
 * ACTIVE abonements of a client as the price engine needs them (docs/loyalty-stage3-api.md,
 * section 5), in one query per pricing:
 * - a counter covers the services of its template line, a template the levels it lists, by
 *   the rule «Состав»: `removedAt IS NULL OR removedAt > issuedAt` of the account;
 * - the reserve of a counter: items with it in bookings of any location of the brand that are
 *   not deleted, not CANCELLED, not NO_SHOW decided without a write-off, and have no net VISIT
 *   line (a completed visit not written off yet still holds it); the priced booking excluded;
 * - freezes with their actual end (an early end moves endDate, a cancelled one ends before
 *   it starts).
 */
@Injectable()
export class AbonementCoverageService {
  constructor(private readonly db: DatabaseService) {}

  async abonementsFor(
    brandId: string,
    clientId: string,
    options: AbonementsForOptions = {},
  ): Promise<PricingAbonementEntry[]> {
    const db = options.tx ?? this.db;
    const excluded = options.excludeBookingId ?? null;
    const rows = await db.$queryRaw<AbonementCoverageRow[]>`
      SELECT a."id" AS "accountId",
             a."name",
             a."issuedAt",
             to_char(a."validUntil", 'YYYY-MM-DD') AS "validUntil",
             to_char(d."startDeadline", 'YYYY-MM-DD') AS "startDeadline",
             d."validityValue",
             d."validityUnit",
             COALESCE((
               SELECT json_agg(json_build_object(
                        'startDate', to_char(f."startDate", 'YYYY-MM-DD'),
                        'endDate', to_char(f."endDate", 'YYYY-MM-DD')))
               FROM "AbonementFreeze" f
               WHERE f."accountId" = a."id" AND f."endDate" >= f."startDate"
             ), '[]'::json) AS "freezes",
             COALESCE((
               SELECT json_agg(l."priceLevelId")
               FROM "AbonementTemplateLevel" l
               WHERE l."templateId" = d."templateId"
                 AND (l."removedAt" IS NULL OR l."removedAt" > a."issuedAt")
             ), '[]'::json) AS "levelIds",
             COALESCE((
               SELECT json_agg(json_build_object(
                        'id', c."id",
                        'title', c."title",
                        'initialVisits', c."initialVisits",
                        'balance', c."balance",
                        'visitPrice', c."visitPrice"::text,
                        'reserved', (
                          SELECT COUNT(*)
                          FROM "BookingItem" bi
                          JOIN "Booking" b ON b."id" = bi."bookingId"
                          WHERE bi."abonementCounterId" = c."id"
                            AND b."deletedAt" IS NULL
                            AND b."status" <> 'CANCELLED'
                            AND b."id" <> ${excluded ?? ''}
                            AND NOT (b."status" = 'NO_SHOW' AND EXISTS (
                              SELECT 1 FROM "AbonementNoShow" n
                              WHERE n."bookingItemId" = bi."id" AND n."writesOff" = false))
                            AND NOT EXISTS (
                              SELECT 1 FROM "LoyaltyEntry" e
                              WHERE e."bookingItemId" = bi."id"
                                AND e."kind" IN ('VISIT', 'VISIT_REVERSAL')
                              GROUP BY e."bookingItemId"
                              HAVING SUM(e."amount") < 0)
                        ),
                        'serviceIds', COALESCE((
                          SELECT json_agg(ls."serviceId")
                          FROM "AbonementTemplateLineService" ls
                          JOIN "AbonementTemplateLine" tl ON tl."id" = ls."lineId"
                          WHERE ls."lineId" = c."templateLineId"
                            AND (tl."removedAt" IS NULL OR tl."removedAt" > a."issuedAt")
                            AND (ls."removedAt" IS NULL OR ls."removedAt" > a."issuedAt")
                        ), '[]'::json)
                      ) ORDER BY c."sortOrder")
               FROM "AbonementCounter" c
               WHERE c."accountId" = a."id"
             ), '[]'::json) AS "counters"
      FROM "LoyaltyAccount" a
      JOIN "AbonementDetails" d ON d."accountId" = a."id"
      WHERE a."brandId" = ${brandId}
        AND a."clientId" = ${clientId}
        AND a."type" = 'ABONEMENT'
        AND a."status" = 'ACTIVE'
      ORDER BY a."issuedAt", a."id"`;
    return rows.map((row) => this.entry(row));
  }

  /** Locks the abonement accounts (FOR UPDATE, id order) until the transaction ends. */
  async lock(
    tx: Prisma.TransactionClient,
    accountIds: readonly string[],
  ): Promise<void> {
    const ids = [...new Set(accountIds)].sort();
    if (ids.length === 0) return;
    await tx.$queryRaw`
      SELECT "id" FROM "LoyaltyAccount"
      WHERE "id" IN (${Prisma.join(ids)})
      ORDER BY "id"
      FOR UPDATE`;
  }

  private entry(row: AbonementCoverageRow): PricingAbonementEntry {
    return {
      accountId: row.accountId,
      name: row.name,
      issuedAtMs: row.issuedAt.getTime(),
      validUntil: row.validUntil,
      // A term that has not started ends at the latest «start deadline + term - 1 day».
      lastDay:
        row.validUntil ??
        (row.startDeadline === null
          ? '9999-12-31'
          : validUntilFrom(
              row.startDeadline,
              row.validityValue,
              row.validityUnit as ValidityUnit,
            )),
      freezes: row.freezes,
      levelIds: row.levelIds,
      counters: row.counters.map((counter) => ({
        counterId: counter.id,
        title: counter.title,
        total: counter.initialVisits,
        balance: counter.balance,
        reserved: Number(counter.reserved),
        visitPrice: MoneyUtils.toMinor(new Prisma.Decimal(counter.visitPrice)),
        serviceIds: counter.serviceIds,
      })),
    };
  }
}
