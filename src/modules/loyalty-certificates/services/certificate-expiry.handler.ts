import { Injectable } from '@nestjs/common';
import { LoyaltyAccountType, Prisma } from '@prisma/client';
import { TimeUtils } from '../../../shared/time/time.utils.js';
import { AuditActor } from '../../audit/interfaces/audit-actor.interface.js';
import { AuditEntity } from '../../audit/enums/audit-entity.enum.js';
import { AuditEvent } from '../../audit/enums/audit-event.enum.js';
import { DomainEventPublisher } from '../../domain-events/services/domain-event-publisher.service.js';
import { LOYALTY_SYSTEM_ACTOR } from '../../loyalty-cabinet/constants/loyalty-system-actor.js';
import { LoyaltyExpiryOutcome } from '../../loyalty-cabinet/enums/loyalty-expiry-outcome.enum.js';
import { LoyaltyExpiryHandler } from '../../loyalty-cabinet/interfaces/loyalty-expiry-handler.interface.js';
import { accountPublication } from '../../loyalty-cabinet/rules/account-publication.rules.js';
import { LoyaltyAccountEventsService } from '../../loyalty-cabinet/services/loyalty-account-events.service.js';
import { CertificateExpired, CertificateExpiring } from '../../loyalty/events/loyalty.events.js';
import { LoyaltyAccountWithLocations } from '../../loyalty/interfaces/loyalty-account-with-locations.interface.js';
import { LoyaltyLedgerFacade } from '../../loyalty/loyalty-ledger.facade.js';
import { certificateValidUntilOf } from '../../loyalty/rules/certificate-columns.rules.js';
import { soldAccount } from '../../loyalty/rules/loyalty-sale.rules.js';
import { CertificatesExpiring } from '../events/loyalty-certificates.events.js';
import { expiredPayload } from '../rules/certificate-audit.rules.js';
import { expiringSummary } from '../rules/certificate-notice.rules.js';

type Tx = Prisma.TransactionClient;

/**
 * Certificates in the expiry job: the balance burns at the start of the day after the last day
 * (`loyalty.certificate-expired`), a used up one only closes. The client of a certificate with a
 * balance hears it ends soon (`loyalty.certificate-expiring`), the sale location gets the summary
 * of its currency (`loyalty.certificates-expiring`).
 */
@Injectable()
export class CertificateExpiryHandler implements LoyaltyExpiryHandler {
  readonly type = LoyaltyAccountType.CERTIFICATE;
  readonly expiringWhere: Prisma.LoyaltyAccountWhereInput = { clientId: { not: null } };

  constructor(
    private readonly ledger: LoyaltyLedgerFacade,
    private readonly events: LoyaltyAccountEventsService,
    private readonly publisher: DomainEventPublisher,
  ) {}

  async expire(
    tx: Tx,
    account: LoyaltyAccountWithLocations,
  ): Promise<LoyaltyExpiryOutcome | null> {
    const sold = soldAccount(account);
    const occurredAt = TimeUtils.zonedDateStart(
      TimeUtils.addDaysStr(TimeUtils.dateOnlyStr(certificateValidUntilOf(account)), 1),
      sold.timezone,
    );
    const change = await this.ledger.expire(tx, this.type, account.id, {
      occurredAt,
      actor: LOYALTY_SYSTEM_ACTOR,
    });
    if (!change.changed) return null;
    if (account.balance.lte(0)) return LoyaltyExpiryOutcome.USED;
    // A balance that burns is a fact for the journal; a used up one only closes.
    await this.events.publish(
      tx,
      account,
      LOYALTY_SYSTEM_ACTOR,
      accountPublication(
        CertificateExpired,
        { accountId: account.id },
        { eventType: AuditEvent.CERTIFICATE_EXPIRED, payload: expiredPayload(sold) },
      ),
    );
    return LoyaltyExpiryOutcome.EXPIRED;
  }

  expiringGroupKey(row: { soldLocationId: string | null; currency: string }): string {
    return `${row.soldLocationId}|${row.currency}`;
  }

  async tellExpiring(
    tx: Tx,
    accounts: readonly LoyaltyAccountWithLocations[],
  ): Promise<number> {
    const told = accounts.filter((account) => account.clientId && account.balance.gt(0));
    for (const account of told) {
      const validUntil = certificateValidUntilOf(account);
      await this.ledger.markExpiringNotice(tx, account.id, validUntil);
      await this.publisher.publish(tx, CertificateExpiring, {
        brandId: account.brandId,
        locationId: soldAccount(account).soldLocationId,
        actor: LOYALTY_SYSTEM_ACTOR,
        subject: { type: AuditEntity.LOYALTY_ACCOUNT, id: account.id },
        data: {
          accountId: account.id,
          balance: account.balance.toFixed(2),
          validUntil: TimeUtils.dateOnlyStr(validUntil),
        },
      });
    }
    if (told.length)
      await this.publisher.publish(tx, CertificatesExpiring, {
        locationId: soldAccount(told[0]).soldLocationId,
        actor: LOYALTY_SYSTEM_ACTOR,
        data: expiringSummary(told),
      });
    return told.length;
  }

  async remind(
    tx: Tx,
    account: LoyaltyAccountWithLocations,
    actor: AuditActor,
  ): Promise<boolean> {
    if (!account.clientId || account.balance.lte(0)) return false;
    await this.publisher.publish(tx, CertificateExpiring, {
      brandId: account.brandId,
      locationId: soldAccount(account).soldLocationId,
      actor,
      subject: { type: AuditEntity.LOYALTY_ACCOUNT, id: account.id },
      data: {
        accountId: account.id,
        balance: account.balance.toFixed(2),
        validUntil: TimeUtils.dateOnlyStr(certificateValidUntilOf(account)),
      },
    });
    return true;
  }
}
