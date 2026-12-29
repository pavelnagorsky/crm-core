import { Injectable } from '@nestjs/common';
import { LoyaltyAccountType, LoyaltyEntryKind, LoyaltyPurchase, Prisma } from '@prisma/client';
import { DatabaseService } from '../../../database/database.service.js';
import { MoneyUtils } from '../../../shared/money/money.utils.js';
import { TimeUtils } from '../../../shared/time/time.utils.js';
import { ClientNotificationsFacade } from '../../client-notifications/client-notifications.facade.js';
import { ClientsService } from '../../clients/services/clients.service.js';
import { DashboardRangeDto } from '../../dashboard/dto/dashboard-range.dto.js';
import { DashboardRangeService } from '../../dashboard/services/dashboard-range.service.js';
import { BonusLedgerFacade } from '../../loyalty/bonus-ledger.facade.js';
import { OrderLineTitles } from '../../orders/interfaces/order-line-titles.interface.js';
import { OrdersFacade } from '../../orders/orders.facade.js';
import { BonusAccountFilter } from '../interfaces/bonus-account-filter.interface.js';
import { BonusAccountView } from '../interfaces/bonus-account-view.interface.js';
import { BonusAccountsPage } from '../interfaces/bonus-accounts-page.interface.js';
import { BONUS_ENTRY_INCLUDE, BonusEntryView } from '../interfaces/bonus-entry-view.interface.js';
import { BonusReach } from '../interfaces/bonus-reach.interface.js';
import { BonusSummary } from '../interfaces/bonus-summary.interface.js';
import { ClientBonusView } from '../interfaces/client-bonus-view.interface.js';
import { BonusProgramFacade } from '../program/bonus-program.facade.js';
import { bonusBurnDay } from '../program/rules/bonus-burn.rules.js';
import { accountLevel, burnsSoon, nextLevel } from '../rules/bonus-account-view.rules.js';
import { keepRemaining, keepWindow, levelWindow } from '../rules/bonus-level.rules.js';
import { BonusAccountsQuery } from './bonus-accounts.query.js';
import { BonusProgramService } from './bonus-program.service.js';
import { LoyaltyPurchasesService } from './loyalty-purchases.service.js';

const EARNED_KINDS = [
  LoyaltyEntryKind.EARN,
  LoyaltyEntryKind.WELCOME,
  LoyaltyEntryKind.REFERRAL,
  LoyaltyEntryKind.GRANT,
];
const SPENT_KINDS = [
  LoyaltyEntryKind.REDEEM,
  LoyaltyEntryKind.REDEEM_REVERSAL,
  LoyaltyEntryKind.REFUND,
];
/** The reach counts the purchases of 12 months whatever the program counts from. */
const ANY_DAY = TimeUtils.dateOnly('2000-01-01');

/**
 * Reads of the bonus program for the cabinet (docs/loyalty-stage2-api.md, sections 10 and 12):
 * the tab summary, the accounts list, the client card and journal, the reach of the notices.
 */
@Injectable()
export class BonusReadService {
  constructor(
    private readonly db: DatabaseService,
    private readonly accounts: BonusAccountsQuery,
    private readonly program: BonusProgramFacade,
    private readonly programService: BonusProgramService,
    private readonly ledger: BonusLedgerFacade,
    private readonly purchases: LoyaltyPurchasesService,
    private readonly clients: ClientsService,
    private readonly orders: OrdersFacade,
    private readonly clientNotifications: ClientNotificationsFacade,
    private readonly ranges: DashboardRangeService,
  ) {}

  /** A page of the accounts list with what each row shows. */
  async list(
    brandId: string,
    filter: BonusAccountFilter,
    page: { skip: number; take: number },
    now = new Date(),
  ): Promise<{ items: BonusAccountView[]; totalItems: number }> {
    const result = await this.accounts.page(brandId, filter, page, now);
    return { items: views(result), totalItems: result.totalItems };
  }

  /**
   * The four cards: outstanding as of now, the rest over the period of the request in the brand
   * zone (DashboardRangeService rules: the period starts no earlier than the first data).
   */
  async summary(brandId: string, dto: DashboardRangeDto): Promise<BonusSummary> {
    const range = await this.ranges.resolveForBrand(brandId, dto);
    const bonus = Prisma.sql`a."brandId" = ${brandId} AND a."type"::text = ${LoyaltyAccountType.BONUS}`;
    const [outstanding, period] = await Promise.all([
      this.db.$queryRaw<Array<{ amount: string; clients: bigint }>>(Prisma.sql`
        SELECT COALESCE(SUM(a."balance"), 0)::text AS amount, COUNT(*)::bigint AS clients
        FROM "LoyaltyAccount" a
        WHERE ${bonus} AND a."balance" > 0
      `),
      this.db.$queryRaw<
        Array<{ earned: string; spent: string; payments: bigint; expired: string; expiredClients: bigint }>
      >(Prisma.sql`
        SELECT
          COALESCE(SUM(e."amount") FILTER (WHERE e."kind"::text IN (${Prisma.join(EARNED_KINDS)})), 0)::text AS earned,
          COALESCE(-SUM(e."amount") FILTER (WHERE e."kind"::text IN (${Prisma.join(SPENT_KINDS)})), 0)::text AS spent,
          COUNT(*) FILTER (
            WHERE e."kind"::text = ${LoyaltyEntryKind.REDEEM}
              AND NOT EXISTS (
                SELECT 1 FROM "LoyaltyEntry" reversal
                WHERE reversal."paymentId" = e."paymentId"
                  AND reversal."kind"::text = ${LoyaltyEntryKind.REDEEM_REVERSAL}
              )
          )::bigint AS payments,
          COALESCE(-SUM(e."amount") FILTER (WHERE e."kind"::text = ${LoyaltyEntryKind.EXPIRE}), 0)::text AS expired,
          COUNT(DISTINCT e."accountId") FILTER (WHERE e."kind"::text = ${LoyaltyEntryKind.EXPIRE})::bigint AS "expiredClients"
        FROM "LoyaltyEntry" e
        JOIN "LoyaltyAccount" a ON a."id" = e."accountId"
        WHERE ${bonus}
          AND e."occurredAt" >= ${range.from} AND e."occurredAt" < ${range.to}
      `),
    ]);
    const row = period[0];
    return {
      outstanding: {
        amount: Number(outstanding[0]?.amount ?? 0),
        clients: Number(outstanding[0]?.clients ?? 0),
      },
      earned: Number(row?.earned ?? 0),
      spent: { amount: Number(row?.spent ?? 0), payments: Number(row?.payments ?? 0) },
      expired: { amount: Number(row?.expired ?? 0), clients: Number(row?.expiredClients ?? 0) },
    };
  }

  /** Who the notices reach: clients with purchases over 12 months, their emails, SMS by location. */
  async reach(brandId: string, now = new Date()): Promise<BonusReach> {
    const locale = await this.programService.locale(brandId);
    const today = TimeUtils.zonedDateStr(now, locale.timezone);
    const clientIds = await this.purchases.activeClientIds(
      brandId,
      levelWindow(today, ANY_DAY, locale.timezone),
    );
    const [withEmail, sms] = await Promise.all([
      this.clients.countWithEmail(brandId, clientIds),
      Promise.all(locale.locationIds.map((id) => this.clientNotifications.bonusSmsOn(id))),
    ]);
    return {
      clients: clientIds.length,
      withEmail,
      locations: locale.locationIds.length,
      smsLocations: sms.filter(Boolean).length,
    };
  }

  /** The bonus block of a client card; a client without an account has 0 and the first level. 404 for another brand. */
  async clientBonus(brandId: string, clientId: string, now = new Date()): Promise<ClientBonusView> {
    await this.clients.findInBrand(brandId, clientId);
    const [program, locale, account] = await Promise.all([
      this.program.find(brandId),
      this.programService.locale(brandId),
      this.ledger.bonusTimelineOf(brandId, clientId),
    ]);
    const tz = locale.timezone;
    const today = TimeUtils.zonedDateStr(now, tz);
    const countFrom = program?.countPurchasesFrom ?? ANY_DAY;
    const spend = await this.purchases.spendOf(
      brandId,
      clientId,
      levelWindow(today, countFrom, tz),
    );
    const level = accountLevel(program, account?.levelId ?? null);
    const reviewOn = account?.levelReviewOn ? TimeUtils.dateOnlyStr(account.levelReviewOn) : null;
    const keep =
      level && account?.levelId && reviewOn
        ? keepRemaining(
            level.threshold,
            await this.purchases.spendOf(
              brandId,
              clientId,
              keepWindow(reviewOn, today, countFrom, tz),
            ),
          )
        : null;
    return {
      programEnabled: program?.enabled ?? false,
      balance: account?.balance ?? 0,
      burnOn: account ? bonusBurnDay(account, program, tz) : null,
      level,
      levelReachedOn: account?.levelReachedOn ? TimeUtils.dateOnlyStr(account.levelReachedOn) : null,
      levelReviewOn: reviewOn,
      keepRemaining: keep ? MoneyUtils.format(keep) : null,
      spend12m: MoneyUtils.format(spend),
      nextLevel: nextLevel(program, level, spend),
    };
  }

  /** A page of the bonus journal of a client, newest line first. 404 for another brand. */
  async entries(
    brandId: string,
    clientId: string,
    window: { page: number; pageSize: number },
  ): Promise<{ items: BonusEntryView[]; totalItems: number }> {
    await this.clients.findInBrand(brandId, clientId);
    const account = await this.ledger.bonusTimelineOf(brandId, clientId);
    if (!account) return { items: [], totalItems: 0 };
    // A reward line that moved nothing only records its forgiven part: not shown.
    const where = { accountId: account.id, amount: { not: 0 } };
    const [rows, totalItems] = await Promise.all([
      this.db.loyaltyEntry.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        include: BONUS_ENTRY_INCLUDE,
        skip: (window.page - 1) * window.pageSize,
        take: window.pageSize,
      }),
      this.db.loyaltyEntry.count({ where }),
    ]);
    const purchases = rows.flatMap((row) => (row.purchase ? [row.purchase] : []));
    const titles = await this.orders.lineTitles({
      bookingIds: purchases.flatMap((purchase) => (purchase.bookingId ? [purchase.bookingId] : [])),
      orderIds: purchases.flatMap((purchase) => (purchase.orderId ? [purchase.orderId] : [])),
    });
    return {
      items: rows.map((row) => ({ row, titles: purchaseTitles(row.purchase, titles) })),
      totalItems,
    };
  }
}

function purchaseTitles(
  purchase: Pick<LoyaltyPurchase, 'bookingId' | 'orderId'> | null,
  titles: OrderLineTitles,
): string[] {
  if (purchase?.bookingId) return titles.byBooking.get(purchase.bookingId) ?? [];
  if (purchase?.orderId) return titles.byOrder.get(purchase.orderId) ?? [];
  return [];
}

function views({ rows, context }: BonusAccountsPage): BonusAccountView[] {
  return rows.map((row) => {
    const level = accountLevel(context.program, row.levelId);
    const spend = MoneyUtils.decimal(row.spend12m);
    return {
      row,
      level,
      expiringSoon: burnsSoon(row.burnOn, context.today),
      spend12m: MoneyUtils.format(spend),
      nextLevel: nextLevel(context.program, level, spend),
    };
  });
}
