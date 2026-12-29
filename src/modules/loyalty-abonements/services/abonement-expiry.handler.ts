import { Injectable } from '@nestjs/common';
import { LoyaltyAccountType, Prisma } from '@prisma/client';
import { DatabaseService } from '../../../database/database.service.js';
import { TimeUtils } from '../../../shared/time/time.utils.js';
import { AuditActor } from '../../audit/interfaces/audit-actor.interface.js';
import { AuditEntity } from '../../audit/enums/audit-entity.enum.js';
import { DomainEventPublisher } from '../../domain-events/services/domain-event-publisher.service.js';
import { LOYALTY_SYSTEM_ACTOR } from '../../loyalty-cabinet/constants/loyalty-system-actor.js';
import { LoyaltyExpiryOutcome } from '../../loyalty-cabinet/enums/loyalty-expiry-outcome.enum.js';
import { LoyaltyExpiryHandler } from '../../loyalty-cabinet/interfaces/loyalty-expiry-handler.interface.js';
import { LoyaltyExpiryStart } from '../../loyalty-cabinet/interfaces/loyalty-expiry-start.interface.js';
import { LoyaltyAccountWithLocations } from '../../loyalty/interfaces/loyalty-account-with-locations.interface.js';
import { LoyaltyLedgerFacade } from '../../loyalty/loyalty-ledger.facade.js';
import { LoyaltyFacade } from '../../loyalty/loyalty.facade.js';
import { certificateToday } from '../../loyalty/rules/certificate-validity.rules.js';
import { soldAccount } from '../../loyalty/rules/loyalty-sale.rules.js';
import { AbonementExpiring, AbonementsExpiring } from '../events/abonement.events.js';
import { AbonementExpiringCandidate } from '../interfaces/abonement-expiring-candidate.interface.js';
import { abonementsExpiringSummary, freeVisits } from '../rules/abonement-expiring.rules.js';
import { AbonementTermService } from './abonement-term.service.js';

/**
 * Abonements in the expiry job (docs/loyalty-stage3-api.md, section 8): the term starts after the
 * start deadline, the free visits burn after the last day (`AbonementTermService`). The client of
 * an abonement with free visits hears it ends soon (`loyalty.abonement-expiring`), the sale
 * location gets the summary (`loyalty.abonements-expiring`).
 */
@Injectable()
export class AbonementExpiryHandler implements LoyaltyExpiryHandler {
  readonly type = LoyaltyAccountType.ABONEMENT;
  readonly expiringWhere: Prisma.LoyaltyAccountWhereInput = {};
  readonly start: LoyaltyExpiryStart = {
    where: (timezones, now) => ({
      validUntil: null,
      OR: timezones.map((timezone) => ({
        timezone,
        abonement: {
          validFrom: null,
          startDeadline: {
            lt: TimeUtils.dateOnly(certificateToday(now, timezone)),
          },
        },
      })),
    }),
    run: (account, now) => this.term.startIfDue(account, now),
  };

  constructor(
    private readonly loyalty: LoyaltyFacade,
    private readonly ledger: LoyaltyLedgerFacade,
    private readonly term: AbonementTermService,
    private readonly publisher: DomainEventPublisher,
    private readonly db: DatabaseService,
  ) {}

  async expire(
    account: LoyaltyAccountWithLocations,
    now: Date,
  ): Promise<LoyaltyExpiryOutcome | null> {
    return (await this.term.expireIfDue(account, now))
      ? LoyaltyExpiryOutcome.EXPIRED
      : null;
  }

  expiringGroupKey(row: { soldLocationId: string | null }): string {
    return row.soldLocationId ?? '';
  }

  async tellExpiring(
    accounts: readonly LoyaltyAccountWithLocations[],
  ): Promise<number> {
    const locationId = soldAccount(accounts[0]).soldLocationId;
    const free = await this.freeVisitsOf(accounts);
    const told: AbonementExpiringCandidate[] = [];
    for (const account of accounts) {
      if (!account.validUntil) continue;
      const visits = free.get(account.id) ?? 0;
      if (visits <= 0) continue;
      const validUntil = TimeUtils.dateOnlyStr(account.validUntil);
      await this.ledger.markExpiringNotice(account.id, account.validUntil);
      await this.publisher.publish(AbonementExpiring, {
        brandId: account.brandId,
        locationId,
        actor: LOYALTY_SYSTEM_ACTOR,
        subject: { type: AuditEntity.LOYALTY_ACCOUNT, id: account.id },
        data: { accountId: account.id, visits, validUntil },
      });
      told.push({ accountId: account.id, visits, validUntil });
    }
    if (told.length)
      await this.publisher.publish(AbonementsExpiring, {
        locationId,
        actor: LOYALTY_SYSTEM_ACTOR,
        data: abonementsExpiringSummary(told),
      });
    return told.length;
  }

  async remind(
    account: LoyaltyAccountWithLocations,
    actor: AuditActor,
  ): Promise<boolean> {
    if (!account.validUntil || !account.clientId) return false;
    const visits = (await this.freeVisitsOf([account])).get(account.id) ?? 0;
    if (visits <= 0) return false;
    await this.publisher.publish(AbonementExpiring, {
      brandId: account.brandId,
      locationId: soldAccount(account).soldLocationId,
      actor,
      subject: { type: AuditEntity.LOYALTY_ACCOUNT, id: account.id },
      data: {
        accountId: account.id,
        visits,
        validUntil: TimeUtils.dateOnlyStr(account.validUntil),
      },
    });
    return true;
  }

  /** Visits left per account that nobody has booked yet. */
  private async freeVisitsOf(
    accounts: readonly LoyaltyAccountWithLocations[],
  ): Promise<Map<string, number>> {
    const ids = accounts.map((account) => account.id);
    const { byCounter: reserved } = await this.loyalty.abonementReserve(
      ids,
      {},
    );
    const counters = await this.db.abonementCounter.findMany({
      where: { accountId: { in: ids } },
      select: { id: true, accountId: true, balance: true },
    });
    return new Map(
      ids.map((id) => [
        id,
        freeVisits(
          counters.filter((counter) => counter.accountId === id),
          reserved,
        ),
      ]),
    );
  }
}
