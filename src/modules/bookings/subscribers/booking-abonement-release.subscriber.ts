import { Injectable, Logger } from '@nestjs/common';
import { LoyaltyAccountStatus } from '@prisma/client';
import { DatabaseService } from '../../../database/database.service.js';
import { AuditEntity } from '../../audit/enums/audit-entity.enum.js';
import {
  DomainEventSubscriber,
  OnDomainEvent,
} from '../../domain-events/decorators/on-domain-event.decorator.js';
import type { DomainEventMessage } from '../../domain-events/interfaces/domain-event-message.interface.js';
import { withSubjectLock } from '../../domain-events/with-subject-lock.js';
import {
  AbonementClientChanged,
  AbonementFrozen,
  AbonementRefunded,
} from '../../loyalty-abonements/events/abonement.events.js';
import { AbonementVoided } from '../../loyalty/events/loyalty.events.js';
import { LoyaltyFacade } from '../../loyalty/loyalty.facade.js';
import { BOOKINGS_ABONEMENT_RELEASE_QUEUE } from '../constants/abonement-release-queue.constants.js';
import { AbonementReleaseRequest } from '../interfaces/abonement-release-request.interface.js';
import { BookingAbonementReleaseService } from '../services/write/booking-abonement-release.service.js';

type VoidReason = Extract<AbonementReleaseRequest['reason'], 'REFUND' | 'SALE_VOIDED'>;

/**
 * Future bookings leave an abonement that no longer covers them (docs/refactoring-plan.md, D10;
 * docs/loyalty-stage3-api.md, section 5): a voided abonement covers none, a handed over one only
 * the bookings of its new client, a frozen one none on its freeze days. Each event syncs the
 * bookings to the abonement as it is now, so a repeated or reordered event changes nothing more.
 * The loyalty dialog lists the same bookings from `previewAbonementRelease`.
 */
@Injectable()
@DomainEventSubscriber(BOOKINGS_ABONEMENT_RELEASE_QUEUE)
export class BookingAbonementReleaseSubscriber {
  private readonly logger = new Logger(BookingAbonementReleaseSubscriber.name);

  constructor(
    private readonly db: DatabaseService,
    private readonly loyalty: LoyaltyFacade,
    private readonly release: BookingAbonementReleaseService,
  ) {}

  @OnDomainEvent(AbonementFrozen, AbonementClientChanged, AbonementRefunded)
  async onAbonementChanged(
    event: DomainEventMessage<{ accountId: string }>,
  ): Promise<void> {
    await this.sync(event.data.accountId, 'REFUND');
  }

  @OnDomainEvent(AbonementVoided)
  async onAbonementVoided(
    event: DomainEventMessage<{ accountId: string }>,
  ): Promise<void> {
    await this.sync(event.data.accountId, 'SALE_VOIDED');
  }

  /** `voidReason` names the release of a voided abonement: a refund or a voided sale. */
  private async sync(accountId: string, voidReason: VoidReason): Promise<void> {
    const released = await this.db.$transaction(
      async (tx) => {
        await withSubjectLock(tx, {
          type: AuditEntity.LOYALTY_ACCOUNT,
          id: accountId,
        });
        // The lock a booking write takes before it reads the abonement reserve.
        await this.loyalty.lockAbonementAccounts(tx, [accountId]);
        const state = await this.loyalty.abonementCoverageState(tx, accountId);
        if (!state) return 0;
        if (state.status === LoyaltyAccountStatus.VOIDED)
          return (
            await this.release.release(tx, { accountId, reason: voidReason })
          ).length;
        let count = 0;
        if (state.clientId)
          count += (
            await this.release.release(tx, {
              accountId,
              exceptClientId: state.clientId,
              reason: 'TRANSFER',
            })
          ).length;
        for (const freeze of state.freezes)
          count += (
            await this.release.release(tx, {
              accountId,
              from: freeze.startDate,
              to: freeze.endDate,
              reason: 'FREEZE',
            })
          ).length;
        return count;
      },
      { maxWait: 5_000, timeout: 30_000 },
    );
    if (released > 0)
      this.logger.log(
        `abonement bookings released: accountId=${accountId} bookings=${released}`,
      );
  }
}
