import { Injectable } from '@nestjs/common';
import {
  AuditEvent,
  LoyaltyAccountStatus,
  LoyaltyAccountType,
  Prisma,
} from '@prisma/client';
import { TimeUtils } from '../../../shared/time/time.utils.js';
import { LoyaltyAccountWithLocations } from '../../loyalty/interfaces/loyalty-account-with-locations.interface.js';
import { LoyaltyFacade } from '../../loyalty/loyalty.facade.js';
import {
  certificateToday,
  isPastValidity,
} from '../../loyalty/rules/certificate-validity.rules.js';
import { ABONEMENT_SYSTEM_ACTOR } from '../constants/abonement-system-actor.js';
import { AbonementExpired, AbonementStarted } from '../events/abonement.events.js';
import { expiredPayload } from '../rules/abonement-audit.rules.js';
import { AbonementEventsService } from './abonement-events.service.js';
import { AbonementReserveService } from './abonement-reserve.service.js';

/**
 * The term of an abonement by the clock (docs/loyalty-stage3-api.md, section 8): the start
 * after the start deadline and the expiry after the last day. Runs in the caller's transaction
 * on an account the caller locked and read in it.
 */
@Injectable()
export class AbonementTermService {
  constructor(
    private readonly loyalty: LoyaltyFacade,
    private readonly reserve: AbonementReserveService,
    private readonly events: AbonementEventsService,
  ) {}

  /**
   * START of an ACTIVE abonement whose start deadline passed in its zone: the first day is the
   * day after the deadline, the line is dated the start of that day. True when it started.
   */
  async startIfDue(
    tx: Prisma.TransactionClient,
    account: LoyaltyAccountWithLocations,
    now: Date,
  ): Promise<boolean> {
    if (
      account.type !== LoyaltyAccountType.ABONEMENT ||
      account.status !== LoyaltyAccountStatus.ACTIVE ||
      account.validUntil
    )
      return false;
    const details = await tx.abonementDetails.findUnique({
      where: { accountId: account.id },
      select: { validFrom: true, startDeadline: true },
    });
    if (!details?.startDeadline || details.validFrom) return false;
    const deadline = TimeUtils.dateOnlyStr(details.startDeadline);
    if (deadline >= certificateToday(now, account.timezone)) return false;
    const startDay = TimeUtils.addDaysStr(deadline, 1);
    const change = await this.loyalty.startAbonement(tx, {
      accountId: account.id,
      startDay,
      occurredAt: TimeUtils.zonedDateStart(startDay, account.timezone),
      actor: ABONEMENT_SYSTEM_ACTOR,
    });
    if (!change.changed || !change.account.validUntil) return false;
    await this.events.publish(
      tx,
      AbonementStarted,
      {
        accountId: account.id,
        validFrom: startDay,
        validUntil: TimeUtils.dateOnlyStr(change.account.validUntil),
        reason: 'DEADLINE',
      },
      account,
      ABONEMENT_SYSTEM_ACTOR,
      null,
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
    tx: Prisma.TransactionClient,
    account: LoyaltyAccountWithLocations,
    now: Date,
  ): Promise<LoyaltyAccountWithLocations | null> {
    if (
      account.type !== LoyaltyAccountType.ABONEMENT ||
      account.status !== LoyaltyAccountStatus.ACTIVE ||
      !account.validUntil ||
      !isPastValidity(account.validUntil, certificateToday(now, account.timezone))
    )
      return null;
    const occurredAt = TimeUtils.zonedDateStart(
      TimeUtils.addDaysStr(TimeUtils.dateOnlyStr(account.validUntil), 1),
      account.timezone,
    );
    const reserved = await this.reserve.reserved([account.id], tx);
    const change = await this.loyalty.expire(
      tx,
      account.id,
      { occurredAt, actor: ABONEMENT_SYSTEM_ACTOR },
      reserved,
    );
    if (!change.changed) return null;
    const burnt = account.balance.minus(change.account.balance).toNumber();
    if (burnt > 0)
      await this.events.publish(
        tx,
        AbonementExpired,
        { accountId: account.id, visits: burnt },
        account,
        ABONEMENT_SYSTEM_ACTOR,
        {
          eventType: AuditEvent.ABONEMENT_EXPIRED,
          payload: expiredPayload(account, change.account),
        },
      );
    return change.account;
  }
}
