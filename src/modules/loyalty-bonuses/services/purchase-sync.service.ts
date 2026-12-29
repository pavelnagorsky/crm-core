import { Injectable } from '@nestjs/common';
import { LoyaltyEntryKind, LoyaltyPurchase, Prisma } from '@prisma/client';
import { requireTransaction } from '../../../shared/database/transactions/transaction-context.js';
import { PurchaseBonusTotal } from '../../loyalty/interfaces/purchase-bonus-total.interface.js';
import { DatabaseService } from '../../../database/database.service.js';
import { AdvisoryLock } from '../../../shared/database/transactions/advisory-lock.js';
import { TimeUtils } from '../../../shared/time/time.utils.js';
import { AuditEntity } from '../../audit/enums/audit-entity.enum.js';
import { ClientsService } from '../../clients/services/clients.service.js';
import { DomainEventPublisher } from '../../domain-events/services/domain-event-publisher.service.js';
import { BonusLedgerFacade } from '../../loyalty/bonus-ledger.facade.js';
import { BonusLineRequest } from '../../loyalty/interfaces/bonus-line-request.interface.js';
import { LoyaltyFacade } from '../../loyalty/loyalty.facade.js';
import { OrdersFacade } from '../../orders/orders.facade.js';
import { BonusesEarned } from '../events/bonus.events.js';
import { BonusSyncScope } from '../interfaces/bonus-sync-scope.interface.js';
import { PurchaseAccrualRule } from '../interfaces/purchase-accrual-rule.interface.js';
import { PurchaseRef } from '../interfaces/purchase-ref.interface.js';
import { PurchaseSource } from '../interfaces/purchase-source.interface.js';
import { PurchaseSyncContext } from '../interfaces/purchase-sync-context.interface.js';
import { BonusProgramFacade } from '../program/bonus-program.facade.js';
import {
  accrualRule,
  bonusTarget,
  earnDelta,
  NO_ACCRUAL_RULE,
  purchaseEntryMeta,
  purchaseLineTotal,
} from '../rules/bonus-accrual.rules.js';
import { purchaseAmounts } from '../rules/purchase-amounts.rules.js';
import { BonusLevelChangeService } from './bonus-level-change.service.js';
import { BONUS_PROGRAM_LOCK, BonusProgramService } from './bonus-program.service.js';
import { BonusRewardsService } from './bonus-rewards.service.js';
import { LoyaltyPurchasesService } from './loyalty-purchases.service.js';
import { PurchaseSourceReader } from './purchase-source.reader.js';

/** Advisory lock scope of one visit or sale: two events of it never sync at once. */
export const LOYALTY_PURCHASE_LOCK = 'loyalty-purchase';

/**
 * The purchase of a visit or a sale and its bonuses (docs/loyalty-stage2-api.md, sections 3, 4
 * and 7). `syncPurchase` reads the visit or sale as it is now and brings the purchase and its
 * lines to it: amounts, the rule snapshot at the first activation, the EARN difference with
 * forgiveness, WELCOME and REFERRAL, the level raise or rollback, the activity day. It writes
 * differences only, so a repeated or reordered event converges to the same state. Locks: the
 * purchase, the program (shared), then the bonus accounts in id order.
 */
@Injectable()
export class PurchaseSyncService {
  constructor(
    private readonly db: DatabaseService,
    private readonly reader: PurchaseSourceReader,
    private readonly orders: OrdersFacade,
    private readonly clients: ClientsService,
    private readonly programs: BonusProgramFacade,
    private readonly programService: BonusProgramService,
    private readonly loyalty: LoyaltyFacade,
    private readonly ledger: BonusLedgerFacade,
    private readonly purchases: LoyaltyPurchasesService,
    private readonly rewards: BonusRewardsService,
    private readonly levels: BonusLevelChangeService,
    private readonly publisher: DomainEventPublisher,
  ) {}

  /** The sync of one event in its own transaction; an error goes back to the queue. */
  sync(ref: PurchaseRef, context: PurchaseSyncContext): Promise<void> {
    return this.db.$transaction(() => this.syncPurchase(ref, context), {
      retryLabel: 'loyalty-purchase-sync',
      timeout: 30_000,
    });
  }

  /** The client's first completed visit, when there is one: its first-visit rewards. */
  async syncFirstVisit(
    clientId: string,
    context: PurchaseSyncContext,
  ): Promise<void> {
    const first = await this.rewards.otherFirstVisit(clientId, null);
    if (first) await this.sync({ bookingId: first }, context);
  }

  /** The sale of a certificate or an abonement: a void or a refund of it moves the bonuses. */
  async syncSoldAccount(
    accountId: string,
    context: PurchaseSyncContext,
  ): Promise<void> {
    const account = await this.loyalty.findAccount(accountId);
    if (account?.orderId)
      await this.sync({ orderId: account.orderId }, context);
  }

  /**
   * `resync`: a first-visit reward taken back here goes to the client's first completed visit now,
   * synced in this transaction without a resync of its own. Its purchase lock is taken right after
   * this one, before the program lock: only a purchase holding a reward does that, and a client has
   * one such purchase, so two syncs never wait on each other's purchase.
   */
  async syncPurchase(
    ref: PurchaseRef,
    context: PurchaseSyncContext,
    resync = true,
  ): Promise<void> {
    const target = await this.resolve(ref);
    await AdvisoryLock.xact(
      LOYALTY_PURCHASE_LOCK,
      target.bookingId ?? target.orderId!,
    );
    const existing = await this.db.loyaltyPurchase.findUnique({
      where: target.bookingId
        ? { bookingId: target.bookingId }
        : { orderId: target.orderId! },
    });
    const read = target.bookingId
      ? await this.reader.readVisit(target.bookingId)
      : await this.reader.readSale(target.orderId!);
    const source = read ?? (existing && goneSource(existing));
    const clientId = source?.clientId ?? existing?.clientId ?? null;
    if (!source || !clientId) return;
    const amounts = purchaseAmounts(source);
    if (!existing && !amounts.active) return;
    const totals = existing
      ? await this.ledger.purchaseBonusTotals(existing.id)
      : [];
    const heir =
      resync && existing ? await this.rewardHeir(existing, totals) : null;
    if (heir) await AdvisoryLock.xact(LOYALTY_PURCHASE_LOCK, heir);

    await AdvisoryLock.xactShared(BONUS_PROGRAM_LOCK, context.brandId);
    const program = await this.programs.find(context.brandId);
    const locale = await this.programService.locale(context.brandId);
    const formerClientId =
      existing && existing.clientId !== clientId ? existing.clientId : null;
    const referrerId =
      (await this.clients.referralOf(clientId))?.referredById ?? null;
    await this.ledger.lockBonusAccounts(context.brandId, [
      clientId,
      ...(formerClientId ? [formerClientId] : []),
      ...(referrerId ? [referrerId] : []),
      ...totals.map((total) => total.clientId),
    ]);
    const base: Omit<BonusSyncScope, 'purchase'> = {
      ...context,
      program,
      locale,
      today: TimeUtils.zonedDateStr(context.now, locale.timezone),
      totals,
      entryAt: totals.length ? context.now : source.occurredAt,
    };

    // A first-visit reward this purchase took back (from its client before this sync).
    let revoked =
      existing !== null &&
      formerClientId !== null &&
      (await this.leave({ ...base, purchase: existing }, formerClientId));
    const rule =
      amounts.active && (!existing || formerClientId)
        ? await this.snapshot(base, clientId)
        : null;
    const purchase = await this.writeRow(existing, source, {
      brandId: context.brandId,
      clientId,
      ...amounts,
      ...(rule ?? {}),
      ...(formerClientId ? { bonusForgiven: 0, earnedEventAt: null } : {}),
    });
    const scope: BonusSyncScope = { ...base, purchase };
    if (await this.accrue(scope, clientId)) revoked = true;
    if (await this.rewards.syncReferral(scope, clientId, purchase.active))
      revoked = true;
    if (purchase.active) await this.levels.raise(scope, clientId);
    else if (existing?.active && !formerClientId)
      await this.levels.rollback(scope, clientId, purchase.occurredAt);
    await this.touchActivity(scope, clientId);
    if (existing && formerClientId) {
      if (existing.active)
        await this.levels.rollback(scope, formerClientId, existing.occurredAt);
      await this.touchActivity(scope, formerClientId);
    }
    // A visit that became the first one after the read is synced by its own event.
    if (
      heir &&
      revoked &&
      (await this.rewards.otherFirstVisit(
        existing!.clientId,
        purchase.bookingId,
      )) === heir
    )
      await this.syncPurchase({ bookingId: heir }, context, false);
  }

  /**
   * The visit a first-visit reward of this purchase would go to if taken back: the client's first
   * completed visit other than this one. Null when the purchase holds no reward.
   */
  private async rewardHeir(
    existing: LoyaltyPurchase,
    totals: readonly PurchaseBonusTotal[],
  ): Promise<string | null> {
    const holds = totals.some(
      (total) =>
        total.intended > 0 &&
        (total.kind === LoyaltyEntryKind.WELCOME ||
          total.kind === LoyaltyEntryKind.REFERRAL),
    );
    return holds
      ? this.rewards.otherFirstVisit(existing.clientId, existing.bookingId)
      : null;
  }

  /** An order of a visit leads to its visit; an unknown order stays a sale (it may be gone). */
  private async resolve(
    ref: PurchaseRef,
  ): Promise<{ bookingId: string | null; orderId: string | null }> {
    if ('bookingId' in ref) return { bookingId: ref.bookingId, orderId: null };
    const order = await this.orders.purchaseLines({ orderId: ref.orderId });
    return order?.bookingId
      ? { bookingId: order.bookingId, orderId: null }
      : { bookingId: null, orderId: ref.orderId };
  }

  /**
   * The rule of a purchase activated now: the client's level before this purchase raises it and
   * the prepaid switch; the program off - no rule.
   */
  private async snapshot(
    base: Omit<BonusSyncScope, 'purchase'>,
    clientId: string,
  ): Promise<PurchaseAccrualRule> {
    const program = base.program;
    if (!program?.enabled || !program.levels.length) return NO_ACCRUAL_RULE;
    const current = (
      await this.loyalty.bonusLevelsOf(base.brandId, [clientId])
    ).get(clientId);
    const level =
      program.levels.find((candidate) => candidate.id === current?.levelId) ??
      program.levels[0];
    return accrualRule(level, program.earnOnPrepaidSales);
  }

  private writeRow(
    existing: LoyaltyPurchase | null,
    source: PurchaseSource,
    columns: Omit<
      Prisma.LoyaltyPurchaseUncheckedCreateInput,
      'source' | 'locationId' | 'occurredAt'
    >,
  ): Promise<LoyaltyPurchase> {
    requireTransaction();
    const data = {
      ...columns,
      locationId: source.locationId,
      occurredAt: source.occurredAt,
    };
    if (existing)
      return this.db.loyaltyPurchase.update({
        where: { id: existing.id },
        data,
      });
    return this.db.loyaltyPurchase.create({
      data: {
        ...data,
        source: source.source,
        bookingId: source.bookingId,
        orderId: source.orderId,
      },
    });
  }

  /**
   * EARN and WELCOME of the client of the purchase: the EARN difference to the target, the
   * welcome reward, forgiveness of what the balance could not cover, and `loyalty.bonuses-earned`
   * at the first plus of the purchase. True when the welcome reward was taken back.
   */
  private async accrue(
    scope: BonusSyncScope,
    clientId: string,
  ): Promise<boolean> {
    requireTransaction();
    const { purchase } = scope;
    const target = bonusTarget(purchase, purchase);
    const earned = purchaseLineTotal(
      scope.totals,
      clientId,
      LoyaltyEntryKind.EARN,
      'amount',
    );
    const delta = earnDelta(target, earned, purchase.bonusForgiven);
    const welcome = await this.rewards.welcomeLine(scope, clientId);
    const lines: BonusLineRequest[] = [
      ...(delta.line !== 0
        ? [
            {
              kind: LoyaltyEntryKind.EARN,
              amount: delta.line,
              purchaseId: purchase.id,
            },
          ]
        : []),
      ...(welcome ? [welcome] : []),
    ];
    const result = lines.length
      ? await this.ledger.writeBonusLines({
          brandId: scope.brandId,
          clientId,
          currency: scope.locale.currency,
          lines,
          meta: purchaseEntryMeta(purchase, scope.actor, scope.entryAt),
        })
      : null;
    const earn = result?.lines.find(
      (line) => line.kind === LoyaltyEntryKind.EARN,
    );
    const plus = (result?.lines ?? []).reduce(
      (sum, line) => sum + Math.max(0, line.amount),
      0,
    );
    const announce =
      plus > 0 && purchase.earnedEventAt === null && result?.accountId;
    if (announce)
      await this.publisher.publish(BonusesEarned, {
        brandId: scope.brandId,
        locationId: purchase.locationId,
        actor: scope.actor,
        subject: { type: AuditEntity.LOYALTY_ACCOUNT, id: result.accountId! },
        data: {
          accountId: result.accountId!,
          purchaseId: purchase.id,
          amount: plus,
          balance: result.balance,
        },
      });
    await this.db.loyaltyPurchase.update({
      where: { id: purchase.id },
      data: {
        bonusTarget: target,
        // A take-off the balance could not cover stays with the client as forgiven.
        bonusForgiven:
          delta.forgiven + (earn ? earn.amount - earn.requested : 0),
        ...(announce ? { earnedEventAt: scope.now } : {}),
      },
    });
    return (welcome?.amount ?? 0) < 0;
  }

  /**
   * The purchase moved to another client: the former one gives back what it brought them (EARN,
   * WELCOME, the referral reward of their first visit) by «сколько есть». What their balance cannot
   * cover is forgotten: the purchase starts over for the new client. True when a first-visit reward
   * was taken back.
   */
  private async leave(
    scope: BonusSyncScope,
    clientId: string,
  ): Promise<boolean> {
    const { purchase } = scope;
    const earned = purchaseLineTotal(
      scope.totals,
      clientId,
      LoyaltyEntryKind.EARN,
      'amount',
    );
    const delta = earnDelta(0, earned, purchase.bonusForgiven);
    const welcome = purchaseLineTotal(
      scope.totals,
      clientId,
      LoyaltyEntryKind.WELCOME,
      'intended',
    );
    const lines: BonusLineRequest[] = [
      ...(delta.line < 0
        ? [
            {
              kind: LoyaltyEntryKind.EARN,
              amount: delta.line,
              purchaseId: purchase.id,
            },
          ]
        : []),
      ...(welcome > 0
        ? [
            {
              kind: LoyaltyEntryKind.WELCOME,
              amount: -welcome,
              purchaseId: purchase.id,
            },
          ]
        : []),
    ];
    if (lines.length)
      await this.ledger.writeBonusLines({
        brandId: scope.brandId,
        clientId,
        currency: scope.locale.currency,
        lines,
        meta: purchaseEntryMeta(purchase, scope.actor, scope.now),
      });
    return (
      (await this.rewards.syncReferral(scope, clientId, false)) || welcome > 0
    );
  }

  /** The day of the client's last active purchase on their bonus account, when they have one. */
  private async touchActivity(
    scope: BonusSyncScope,
    clientId: string,
  ): Promise<void> {
    const account = (
      await this.ledger.lockBonusAccounts(scope.brandId, [clientId])
    ).get(clientId);
    if (!account) return;
    const last = await this.purchases.lastActiveAt(scope.brandId, clientId);
    await this.ledger.setLastBonusActivity(
      account.accountId,
      last && TimeUtils.zonedDateStr(last, scope.locale.timezone),
    );
  }
}

/** A visit or sale that is gone for good (a deleted draft): its purchase as a dead source. */
function goneSource(existing: LoyaltyPurchase): PurchaseSource {
  return {
    source: existing.source,
    bookingId: existing.bookingId,
    orderId: existing.orderId,
    clientId: existing.clientId,
    locationId: existing.locationId,
    occurredAt: existing.occurredAt,
    live: false,
    services: existing.servicesAmount.minus(existing.prepaidAmount),
    prepaid: existing.prepaidAmount,
    products: existing.productsAmount,
    nonMoney: existing.nonMoneyAmount,
  };
}
