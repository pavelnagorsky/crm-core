import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { DatabaseService } from '../../../database/database.service.js';
import { MoneyUtils } from '../../../shared/money/money.utils.js';
import { PricingAbonementEntry } from '../../pricing/engine/interfaces/pricing-abonement-entry.interface.js';
import { ValidityUnit } from '../enums/validity-unit.enum.js';
import { AbonementCoverageRow } from '../interfaces/abonement-coverage-row.interface.js';
import { AbonementsForOptions } from '../interfaces/abonements-for-options.interface.js';
import { validUntilFrom } from '../rules/certificate-validity.rules.js';
import { AbonementReserveQuery } from './abonement-reserve.query.js';

/**
 * ACTIVE abonements of a client as the price engine needs them (docs/loyalty-stage3-api.md,
 * section 5), in one query per pricing plus the reserve:
 * - a counter covers the services of its template line, a template the levels it lists, by
 *   the rule «Состав»: `removedAt IS NULL OR removedAt > issuedAt` of the account;
 * - the reserve of a counter comes from `AbonementReserveQuery`, the priced booking excluded;
 * - freezes with their actual end (an early end moves endDate, a cancelled one ends before
 *   it starts).
 */
@Injectable()
export class AbonementCoverageService {
  constructor(
    private readonly db: DatabaseService,
    private readonly reserve: AbonementReserveQuery,
  ) {}

  async abonementsFor(
    brandId: string,
    clientId: string,
    options: AbonementsForOptions = {},
  ): Promise<PricingAbonementEntry[]> {
    const db = options.tx ?? this.db;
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
    const { byCounter } = await this.reserve.reserve(
      rows.map((row) => row.accountId),
      options,
    );
    return rows.map((row) => this.entry(row, byCounter));
  }

  private entry(
    row: AbonementCoverageRow,
    reserved: ReadonlyMap<string, number>,
  ): PricingAbonementEntry {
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
        reserved: reserved.get(counter.id) ?? 0,
        visitPrice: MoneyUtils.toMinor(new Prisma.Decimal(counter.visitPrice)),
        serviceIds: counter.serviceIds,
      })),
    };
  }
}
