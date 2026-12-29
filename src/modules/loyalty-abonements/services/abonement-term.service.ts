import { Injectable } from '@nestjs/common';
import {
  AuditEvent,
  LoyaltyAccountStatus,
  LoyaltyAccountType,
} from '@prisma/client';
import { DatabaseService } from '../../../database/database.service.js';
import { TimeUtils } from '../../../shared/time/time.utils.js';
import { LoyaltyAccountWithLocations } from '../../loyalty/interfaces/loyalty-account-with-locations.interface.js';
import { LoyaltyFacade } from '../../loyalty/loyalty.facade.js';
import { LoyaltyLedgerFacade } from '../../loyalty/loyalty-ledger.facade.js';
import { AbonementLedgerService } from '../../loyalty/services/abonement-ledger.service.js';
import { soldAccount } from '../../loyalty/rules/loyalty-sale.rules.js';
import {
  certificateToday,
  isPastValidityAt,
} from '../../loyalty/rules/certificate-validity.rules.js';
import { LOYALTY_SYSTEM_ACTOR } from '../../loyalty-cabinet/constants/loyalty-system-actor.js';
import { accountPublication } from '../../loyalty-cabinet/rules/account-publication.rules.js';
import { LoyaltyAccountEventsService } from '../../loyalty-cabinet/services/loyalty-account-events.service.js';
import { AbonementExpired, AbonementStarted } from '../events/abonement.events.js';
import { expiredPayload } from '../rules/abonement-audit.rules.js';

/**
 * The term of an abonement by the clock (docs/loyalty-stage3-api.md, section 8): the start
 * after the start deadline and the expiry after the last day. Runs in the caller's transaction
 * on an account the caller locked and read in it.
 */
@Injectable()
export class AbonementTermService {
  constructor(
    private readonly loyalty: LoyaltyFacade,
    private readonly ledger: LoyaltyLedgerFacade,
    private readonly abonements: AbonementLedgerService,
    private readonly events: LoyaltyAccountEventsService,
    private readonly db: DatabaseService,
  ) {}

  /**
   * START of an ACTIVE abonement whose start deadline passed in its zone: the first day is the
   * day after the deadline, the line is dated the start of that day. True when it started.
   */
  async startIfDue(
    account: LoyaltyAccountWithLocations,
    now: Date,
  ): Promise<boolean> {
    if (
      account.type !== LoyaltyAccountType.ABONEMENT ||
      account.status !== LoyaltyAccountStatus.ACTIVE ||
      account.validUntil
    )
      return false;
    const details = await this.db.abonementDetails.findUnique({
      where: { accountId: account.id },
      select: { validFrom: true, startDeadline: true },
    });
    if (!details?.startDeadline || details.validFrom) return false;
    const { timezone } = soldAccount(account);
    const deadline = TimeUtils.dateOnlyStr(details.startDeadline);
    if (deadline >= certificateToday(now, timezone)) return false;
    const startDay = TimeUtils.addDaysStr(deadline, 1);
    const change = await this.abonements.start({
      accountId: account.id,
      startDay,
      occurredAt: TimeUtils.zonedDateStart(startDay, timezone),
      actor: LOYALTY_SYSTEM_ACTOR,
    });
    if (!change.changed || !change.account.validUntil) return false;
    await this.events.publish(
      account,
      LOYALTY_SYSTEM_ACTOR,
      accountPublication(
        AbonementStarted,
        {
          accountId: account.id,
          validFrom: startDay,
          validUntil: TimeUtils.dateOnlyStr(change.account.validUntil),
          reason: 'DEADLINE',
        },
        null,
      ),
    );
    return true;
  }

  /**
   * Expiry of an ACTIVE abonement past its last day: its free visits burn (EXPIRE), the visits
   * held by bookings stay until they are written off or come back (then they burn at once, see
   * the ledger). EXPIRED when nothing is held. The lines are dated the start of the day after
   * the last day. Returns the account after, or null when nothing changed.
   */
  async expireIfDue(
    account: LoyaltyAccountWithLocations,
    now: Date,
  ): Promise<LoyaltyAccountWithLocations | null> {
    if (
      account.type !== LoyaltyAccountType.ABONEMENT ||
      account.status !== LoyaltyAccountStatus.ACTIVE ||
      !account.validUntil ||
      !isPastValidityAt(account, now)
    )
      return null;
    const occurredAt = TimeUtils.zonedDateStart(
      TimeUtils.addDaysStr(TimeUtils.dateOnlyStr(account.validUntil), 1),
      soldAccount(account).timezone,
    );
    const { byCounter: reserved } = await this.loyalty.abonementReserve(
      [account.id],
      {},
    );
    const change = await this.ledger.expire(
      LoyaltyAccountType.ABONEMENT,
      account.id,
      { occurredAt, actor: LOYALTY_SYSTEM_ACTOR },
      reserved,
    );
    if (!change.changed) return null;
    const burnt = account.balance.minus(change.account.balance).toNumber();
    if (burnt > 0)
      await this.events.publish(
        account,
        LOYALTY_SYSTEM_ACTOR,
        accountPublication(
          AbonementExpired,
          { accountId: account.id, visits: burnt },
          {
            eventType: AuditEvent.ABONEMENT_EXPIRED,
            payload: expiredPayload(account, change.account),
          },
        ),
      );
    return change.account;
  }
}
