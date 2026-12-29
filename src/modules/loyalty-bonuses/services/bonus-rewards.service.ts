import { Injectable } from '@nestjs/common';
import {
  LoyaltyEntryKind,
  LoyaltyPurchaseSource,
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

/**
 * Rewards for the first completed visit (docs/loyalty-stage2-api.md, section 7): WELCOME to the
 * client, REFERRAL to whoever referred them. Granted when the first visit is completed with the
 * program on, taken back by «сколько есть» when it stops being completed: what the balance cannot
 * cover is forgiven and stays on record in the line (`requestedAmount`). A grant again repays the
 * forgiven part first, so a reward nets exactly its amount. Lines are signed and keep the purchase,
 * so a repeated sync writes nothing new.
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
  async welcomeLine(
    scope: BonusSyncScope,
    clientId: string,
  ): Promise<BonusLineRequest | null> {
    const { purchase, program } = scope;
    const granted = purchaseLineTotal(
      scope.totals,
      clientId,
      LoyaltyEntryKind.WELCOME,
      'intended',
    );
    if (!purchase.active)
      return granted > 0
        ? {
            kind: LoyaltyEntryKind.WELCOME,
            amount: -granted,
            purchaseId: purchase.id,
          }
        : null;
    if (
      granted > 0 ||
      purchase.source !== LoyaltyPurchaseSource.BOOKING ||
      purchase.rewardType === null ||
      !program?.enabled ||
      program.welcomeBonus <= 0 ||
      !(await this.visits.isFirstCompletedVisit(clientId, purchase.bookingId!))
    )
      return null;
    const account = (
      await this.ledger.lockBonusAccounts(scope.brandId, [clientId])
    ).get(clientId);
    const net = account
      ? await this.ledger.bonusRewardNet(
          account.accountId,
          LoyaltyEntryKind.WELCOME,
        )
      : { intended: 0, forgiven: 0 };
    if (net.intended > 0) return null;
    return {
      kind: LoyaltyEntryKind.WELCOME,
      amount: program.welcomeBonus,
      repay: net.forgiven,
      purchaseId: purchase.id,
    };
  }

  /**
   * The client's first completed visit now, when it is not this one: a reward taken back from this
   * visit may belong to it.
   */
  async otherFirstVisit(
    clientId: string,
    bookingId: string | null,
  ): Promise<string | null> {
    const first = await this.visits.firstCompletedVisitId(clientId);
    return first && first !== bookingId ? first : null;
  }

  /**
   * The referral reward of the client's first completed visit. Active purchase of a PENDING client:
   * PROGRAM_OFF, LIMIT_REACHED or a REFERRAL line to the referrer and GRANTED. A purchase no longer
   * active (or moved to another client, `active = false`): its REFERRAL lines are taken back and the
   * reward is PENDING again. True when a reward was taken back.
   */
  async syncReferral(
    scope: BonusSyncScope,
    clientId: string,
    active: boolean,
  ): Promise<boolean> {
    const { purchase, program } = scope;
    const referral = await this.clients.referralOf(clientId);
    if (!referral) return false;
    const granted = scope.totals.filter(
      (total) =>
        total.kind === LoyaltyEntryKind.REFERRAL &&
        total.referredClientId === clientId &&
        total.intended > 0,
    );
    if (!active) {
      for (const total of granted)
        await this.ledger.writeBonusLines({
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
        (granted.length &&
          referral.referralRewardState === ReferralRewardState.GRANTED) ||
        (decided && !(await this.visits.hasCompletedVisit(clientId)))
      )
        await this.clients.setReferralRewardState(
          clientId,
          ReferralRewardState.PENDING,
        );
      return granted.length > 0;
    }
    if (
      granted.length ||
      !referral.referredById ||
      referral.referralRewardState !== ReferralRewardState.PENDING ||
      purchase.source !== LoyaltyPurchaseSource.BOOKING ||
      !(await this.visits.isFirstCompletedVisit(clientId, purchase.bookingId!))
    )
      return false;
    if (
      !program?.enabled ||
      purchase.rewardType === null ||
      program.referralBonus <= 0
    ) {
      await this.clients.setReferralRewardState(
        clientId,
        ReferralRewardState.PROGRAM_OFF,
      );
      return false;
    }
    if (await this.limitReached(scope, referral.referredById)) {
      await this.clients.setReferralRewardState(
        clientId,
        ReferralRewardState.LIMIT_REACHED,
      );
      return false;
    }
    const referrer = (
      await this.ledger.lockBonusAccounts(scope.brandId, [
        referral.referredById,
      ])
    ).get(referral.referredById);
    const net = referrer
      ? await this.ledger.bonusRewardNet(
          referrer.accountId,
          LoyaltyEntryKind.REFERRAL,
          clientId,
        )
      : { intended: 0, forgiven: 0 };
    const result = await this.ledger.writeBonusLines({
      brandId: scope.brandId,
      clientId: referral.referredById,
      currency: scope.locale.currency,
      lines: [
        {
          kind: LoyaltyEntryKind.REFERRAL,
          amount: program.referralBonus,
          repay: net.forgiven,
          purchaseId: purchase.id,
          referredClientId: clientId,
        },
      ],
      meta: purchaseEntryMeta(purchase, scope.actor, scope.entryAt),
    });
    await this.clients.setReferralRewardState(
      clientId,
      ReferralRewardState.GRANTED,
    );
    // A grant fully repaid from the forgiven part brings nothing new: no notice.
    const added = result.lines[0]?.amount ?? 0;
    if (added > 0)
      await this.publisher.publish(ReferralRewarded, {
        brandId: scope.brandId,
        locationId: purchase.locationId,
        actor: scope.actor,
        subject: { type: AuditEntity.LOYALTY_ACCOUNT, id: result.accountId! },
        data: {
          accountId: result.accountId!,
          referredClientId: clientId,
          amount: added,
          balance: result.balance,
        },
      });
    return false;
  }

  /** The referrer already got `referralMonthlyLimit` rewards this calendar month of the brand. */
  private async limitReached(
    scope: BonusSyncScope,
    referrerId: string,
  ): Promise<boolean> {
    const limit = scope.program?.referralMonthlyLimit ?? null;
    if (limit === null) return false;
    const account = (
      await this.ledger.lockBonusAccounts(scope.brandId, [referrerId])
    ).get(referrerId);
    if (!account) return false;
    const month = scope.today.slice(0, 7);
    const from = TimeUtils.zonedDateStart(`${month}-01`, scope.locale.timezone);
    const next = TimeUtils.dateOnlyStr(
      TimeUtils.addMonthsInTz(TimeUtils.dateOnly(`${month}-01`), 1, 'UTC'),
    );
    const to = TimeUtils.zonedDateStart(next, scope.locale.timezone);
    return (
      (await this.ledger.referralRewardsIn(account.accountId, from, to)) >=
      limit
    );
  }
}

