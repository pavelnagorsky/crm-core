import { Injectable } from '@nestjs/common';
import {
  LoyaltyEntryKind,
  LoyaltyPurchaseSource,
  Prisma,
  ReferralRewardState,
} from '@prisma/client';
import { TimeUtils } from '../../../shared/time/time.utils.js';
import { AuditEntity } from '../../audit/enums/audit-entity.enum.js';
import { ClientAcquisitionReadService } from '../../bookings/aggregates/services/client-acquisition-read.service.js';
import { ClientsService } from '../../clients/services/clients.service.js';
import { DomainEventPublisher } from '../../domain-events/services/domain-event-publisher.service.js';
import { BonusLedgerFacade } from '../../loyalty/bonus-ledger.facade.js';
import { BonusLineRequest } from '../../loyalty/interfaces/bonus-line-request.interface.js';
import { ReferralRewarded } from '../events/bonus.events.js';
import { BonusSyncScope } from '../interfaces/bonus-sync-scope.interface.js';
import { purchaseEntryMeta, purchaseLineTotal } from '../rules/bonus-accrual.rules.js';

type Tx = Prisma.TransactionClient;

/**
 * Rewards for the first completed visit (docs/loyalty-stage2-api.md, section 7): WELCOME to the
 * client, REFERRAL to whoever referred them. Granted when the first visit is completed with the
 * program on, taken back by «сколько есть» when it stops being completed. Lines are signed and
 * keep the purchase, so a repeated sync writes nothing new.
 */
@Injectable()
export class BonusRewardsService {
  constructor(
    private readonly visits: ClientAcquisitionReadService,
    private readonly clients: ClientsService,
    private readonly ledger: BonusLedgerFacade,
    private readonly publisher: DomainEventPublisher,
  ) {}

  /**
   * The WELCOME line the client of the purchase needs now, or null. Granted once per account for
   * the first completed visit when the program was on at its activation and gives a reward;
   * taken back when the visit is no longer active.
   */
  async welcomeLine(tx: Tx, scope: BonusSyncScope, clientId: string): Promise<BonusLineRequest | null> {
    const { purchase, program } = scope;
    const granted = purchaseLineTotal(scope.totals, clientId, LoyaltyEntryKind.WELCOME, 'intended');
    if (!purchase.active)
      return granted > 0 ? { kind: LoyaltyEntryKind.WELCOME, amount: -granted, purchaseId: purchase.id } : null;
    if (
      granted > 0 ||
      purchase.source !== LoyaltyPurchaseSource.BOOKING ||
      purchase.rewardType === null ||
      !program?.enabled ||
      program.welcomeBonus <= 0 ||
      !(await this.visits.isFirstCompletedVisit(clientId, purchase.bookingId!, tx))
    )
      return null;
    const account = (await this.ledger.lockBonusAccounts(tx, scope.brandId, [clientId])).get(clientId);
    if (account && (await this.ledger.intendedBonusNet(tx, account.accountId, LoyaltyEntryKind.WELCOME)) > 0)
      return null;
    return { kind: LoyaltyEntryKind.WELCOME, amount: program.welcomeBonus, purchaseId: purchase.id };
  }

  /**
   * The referral reward of the client's first completed visit. Active purchase of a PENDING client:
   * PROGRAM_OFF, LIMIT_REACHED or a REFERRAL line to the referrer and GRANTED. A purchase no longer
   * active (or moved to another client, `active = false`): its REFERRAL lines are taken back and the
   * reward is PENDING again.
   */
  async syncReferral(tx: Tx, scope: BonusSyncScope, clientId: string, active: boolean): Promise<void> {
    const { purchase, program } = scope;
    const referral = await this.clients.referralOf(tx, clientId);
    if (!referral) return;
    const granted = scope.totals.filter(
      (total) =>
        total.kind === LoyaltyEntryKind.REFERRAL &&
        total.referredClientId === clientId &&
        total.intended > 0,
    );
    if (!active) {
      for (const total of granted)
        await this.ledger.writeBonusLines(tx, {
          brandId: scope.brandId,
          clientId: total.clientId,
          currency: scope.locale.currency,
          lines: [
            {
              kind: LoyaltyEntryKind.REFERRAL,
              amount: -total.intended,
              purchaseId: purchase.id,
              referredClientId: clientId,
            },
          ],
          meta: purchaseEntryMeta(purchase, scope.actor, scope.entryAt),
        });
      const decided =
        referral.referralRewardState === ReferralRewardState.LIMIT_REACHED ||
        referral.referralRewardState === ReferralRewardState.PROGRAM_OFF;
      if (
        (granted.length && referral.referralRewardState === ReferralRewardState.GRANTED) ||
        (decided && !(await this.visits.hasCompletedVisit(clientId, tx)))
      )
        await this.clients.setReferralRewardState(tx, clientId, ReferralRewardState.PENDING);
      return;
    }
    if (
      granted.length ||
      !referral.referredById ||
      referral.referralRewardState !== ReferralRewardState.PENDING ||
      purchase.source !== LoyaltyPurchaseSource.BOOKING ||
      !(await this.visits.isFirstCompletedVisit(clientId, purchase.bookingId!, tx))
    )
      return;
    if (!program?.enabled || purchase.rewardType === null || program.referralBonus <= 0) {
      await this.clients.setReferralRewardState(tx, clientId, ReferralRewardState.PROGRAM_OFF);
      return;
    }
    if (await this.limitReached(tx, scope, referral.referredById)) {
      await this.clients.setReferralRewardState(tx, clientId, ReferralRewardState.LIMIT_REACHED);
      return;
    }
    const result = await this.ledger.writeBonusLines(tx, {
      brandId: scope.brandId,
      clientId: referral.referredById,
      currency: scope.locale.currency,
      lines: [
        {
          kind: LoyaltyEntryKind.REFERRAL,
          amount: program.referralBonus,
          purchaseId: purchase.id,
          referredClientId: clientId,
        },
      ],
      meta: purchaseEntryMeta(purchase, scope.actor, scope.entryAt),
    });
    await this.clients.setReferralRewardState(tx, clientId, ReferralRewardState.GRANTED);
    await this.publisher.publish(tx, ReferralRewarded, {
      brandId: scope.brandId,
      locationId: purchase.locationId,
      actor: scope.actor,
      subject: { type: AuditEntity.LOYALTY_ACCOUNT, id: result.accountId! },
      data: {
        accountId: result.accountId!,
        referredClientId: clientId,
        amount: program.referralBonus,
        balance: result.balance,
      },
    });
  }

  /** The referrer already got `referralMonthlyLimit` rewards this calendar month of the brand. */
  private async limitReached(tx: Tx, scope: BonusSyncScope, referrerId: string): Promise<boolean> {
    const limit = scope.program?.referralMonthlyLimit ?? null;
    if (limit === null) return false;
    const account = (await this.ledger.lockBonusAccounts(tx, scope.brandId, [referrerId])).get(referrerId);
    if (!account) return false;
    const month = scope.today.slice(0, 7);
    const from = TimeUtils.zonedDateStart(`${month}-01`, scope.locale.timezone);
    const next = TimeUtils.dateOnlyStr(TimeUtils.addMonthsInTz(TimeUtils.dateOnly(`${month}-01`), 1, 'UTC'));
    const to = TimeUtils.zonedDateStart(next, scope.locale.timezone);
    return (await this.ledger.referralRewardsIn(tx, account.accountId, from, to)) >= limit;
  }
}

