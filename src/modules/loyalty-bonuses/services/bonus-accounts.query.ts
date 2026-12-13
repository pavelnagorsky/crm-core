import { Injectable } from '@nestjs/common';
import { LoyaltyAccountType, Prisma } from '@prisma/client';
import { DatabaseService } from '../../../database/database.service.js';
import { OrderDirection } from '../../../shared/enums/order-direction.enum.js';
import { TimeUtils } from '../../../shared/time/time.utils.js';
import { clientSearchSql } from '../../clients/rules/client-list-sql.rules.js';
import { BONUS_NOTICE_DAYS } from '../constants/loyalty-bonuses.constants.js';
import { BonusAccountOrderBy } from '../enums/bonus-account-order-by.enum.js';
import { BonusBalanceFilter } from '../enums/bonus-balance-filter.enum.js';
import { BonusAccountFilter } from '../interfaces/bonus-account-filter.interface.js';
import { BonusAccountRow } from '../interfaces/bonus-account-row.interface.js';
import { BonusAccountsContext } from '../interfaces/bonus-accounts-context.interface.js';
import { BonusAccountsPage } from '../interfaces/bonus-accounts-page.interface.js';
import { BonusProgramFacade } from '../program/bonus-program.facade.js';
import { levelWindow } from '../rules/bonus-level.rules.js';
import { BonusProgramService } from './bonus-program.service.js';

/** Purchases before Klendo do not exist: the 12-month window of a brand without a program. */
const NO_COUNT_FROM = TimeUtils.dateOnly('2000-01-01');

const ORDER_COLUMNS: Record<BonusAccountOrderBy, string> = {
  [BonusAccountOrderBy.BALANCE]: 'balance',
  [BonusAccountOrderBy.BURN_ON]: '"burnDate"',
  [BonusAccountOrderBy.SPEND_12M]: 'spend',
  [BonusAccountOrderBy.LAST_ACTIVITY_ON]: '"lastActivityOn"',
};

/**
 * The bonus accounts of a brand for the «Бонусы» tab (docs/loyalty-stage2-api.md, section 10):
 * one per client with bonuses, a journal or a level. The burn day and the sum of 12 months are
 * computed in SQL, so they filter and sort the whole list; the rule is the one of `bonusBurnDay`.
 */
@Injectable()
export class BonusAccountsQuery {
  constructor(
    private readonly db: DatabaseService,
    private readonly program: BonusProgramFacade,
    private readonly programService: BonusProgramService,
  ) {}

  async context(brandId: string, now: Date): Promise<BonusAccountsContext> {
    const [program, locale] = await Promise.all([
      this.program.find(brandId),
      this.programService.locale(brandId),
    ]);
    return { program, locale, today: TimeUtils.zonedDateStr(now, locale.timezone) };
  }

  async page(
    brandId: string,
    filter: BonusAccountFilter,
    page: { skip: number; take: number },
    now: Date,
  ): Promise<BonusAccountsPage> {
    const context = await this.context(brandId, now);
    const base = this.baseSql(brandId, filter, context);
    const where = this.filterSql(filter, context);
    const [rows, count] = await Promise.all([
      this.db.$queryRaw<BonusAccountRow[]>(Prisma.sql`
        WITH base AS (${base})
        SELECT "accountId", "clientId", "firstName", "lastName", "phone", balance, "levelId",
               to_char("levelReviewOn", 'YYYY-MM-DD') AS "levelReviewOn",
               to_char("burnDate", 'YYYY-MM-DD') AS "burnOn",
               spend::text AS "spend12m",
               to_char("lastVisitDay", 'YYYY-MM-DD') AS "lastVisitDay",
               "lastVisitLocationId", "lastVisitLocationName"
        FROM base
        WHERE ${where}
        ORDER BY ${this.orderSql(filter)}
        LIMIT ${page.take} OFFSET ${page.skip}
      `),
      this.db.$queryRaw<Array<{ total: bigint }>>(Prisma.sql`
        WITH base AS (${base})
        SELECT COUNT(*)::bigint AS total FROM base WHERE ${where}
      `),
    ]);
    return { rows, totalItems: Number(count[0]?.total ?? 0), context };
  }

  private baseSql(
    brandId: string,
    filter: BonusAccountFilter,
    { program, locale, today }: BonusAccountsContext,
  ): Prisma.Sql {
    const tz = locale.timezone;
    const window = levelWindow(today, program?.countPurchasesFrom ?? NO_COUNT_FROM, tz);
    const expiryDays = program?.enabled ? program.expiryDays : null;
    const enabledDay = program?.enabledAt ? TimeUtils.zonedDateStr(program.enabledAt, tz) : null;
    const search = filter.search ? Prisma.sql`AND ${clientSearchSql(filter.search)}` : Prisma.empty;
    return Prisma.sql`
      SELECT a."id" AS "accountId", c."id" AS "clientId", c."firstName", c."lastName", c."phone",
             a."balance"::int AS balance, a."levelId", a."levelReviewOn", a."lastActivityOn",
             CASE WHEN ${expiryDays}::int IS NOT NULL AND a."balance" > 0 THEN
               GREATEST(((a."createdAt" AT TIME ZONE 'UTC') AT TIME ZONE ${tz})::date,
                        a."lastActivityOn", ${enabledDay}::date) + ${expiryDays}::int
             END AS "burnDate",
             COALESCE(s.spend, 0) AS spend,
             ((lv."occurredAt" AT TIME ZONE 'UTC') AT TIME ZONE l."timezone")::date AS "lastVisitDay",
             lv."locationId" AS "lastVisitLocationId", l."name" AS "lastVisitLocationName"
      FROM "LoyaltyAccount" a
      JOIN "Client" c ON c."id" = a."clientId"
      LEFT JOIN LATERAL (
        SELECT SUM(p."spendAmount") AS spend
        FROM "LoyaltyPurchase" p
        WHERE p."brandId" = a."brandId" AND p."clientId" = a."clientId" AND p."active"
          AND p."occurredAt" >= ${window.from} AND p."occurredAt" < ${window.to}
      ) s ON true
      LEFT JOIN LATERAL (
        SELECT p."occurredAt", p."locationId"
        FROM "LoyaltyPurchase" p
        WHERE p."brandId" = a."brandId" AND p."clientId" = a."clientId" AND p."active"
        ORDER BY p."occurredAt" DESC, p."id" DESC
        LIMIT 1
      ) lv ON true
      LEFT JOIN "Location" l ON l."id" = lv."locationId"
      WHERE a."brandId" = ${brandId}
        AND a."type"::text = ${LoyaltyAccountType.BONUS}
        ${search}
    `;
  }

  private filterSql(filter: BonusAccountFilter, { program, today }: BonusAccountsContext): Prisma.Sql {
    const conditions: Prisma.Sql[] = [Prisma.sql`true`];
    if (filter.levelId) {
      const first = program?.levels[0];
      conditions.push(
        first?.id === filter.levelId
          ? Prisma.sql`("levelId" IS NULL OR "levelId" = ${filter.levelId})`
          : Prisma.sql`"levelId" = ${filter.levelId}`,
      );
    }
    if (filter.balance === BonusBalanceFilter.POSITIVE) conditions.push(Prisma.sql`balance > 0`);
    if (filter.balance === BonusBalanceFilter.ZERO) conditions.push(Prisma.sql`balance = 0`);
    if (filter.balance === BonusBalanceFilter.EXPIRING)
      conditions.push(
        Prisma.sql`"burnDate" <= ${TimeUtils.addDaysStr(today, BONUS_NOTICE_DAYS)}::date`,
      );
    return Prisma.join(conditions, ' AND ');
  }

  private orderSql(filter: BonusAccountFilter): Prisma.Sql {
    const column = ORDER_COLUMNS[filter.orderBy ?? BonusAccountOrderBy.BALANCE];
    const direction = filter.orderDirection === OrderDirection.ASC ? 'ASC' : 'DESC';
    return Prisma.raw(`${column} ${direction} NULLS LAST, "accountId" ASC`);
  }
}
