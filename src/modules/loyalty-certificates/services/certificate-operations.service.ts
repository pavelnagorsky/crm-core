import { HttpStatus, Injectable } from '@nestjs/common';
import {
  AuditEvent,
  LoyaltyAccount,
  LoyaltyAccountStatus,
  Prisma,
} from '@prisma/client';
import { DatabaseService } from '../../../database/database.service.js';
import { AppException } from '../../../shared/exceptions/app.exception.js';
import { MoneyUtils } from '../../../shared/money/money.utils.js';
import { ErrorCode } from '../../../shared/validation/error-codes.enum.js';
import { AuditActor } from '../../audit/interfaces/audit-actor.interface.js';
import { ClientsService } from '../../clients/services/clients.service.js';
import { LocationService } from '../../location/services/location.service.js';
import { LoyaltyFacade } from '../../loyalty/loyalty.facade.js';
import { LoyaltyAccountWithLocations } from '../../loyalty/interfaces/loyalty-account-with-locations.interface.js';
import { OrdersFacade } from '../../orders/orders.facade.js';
import { PaymentMethod } from '../../payments/enums/payment-method.enum.js';
import { PaymentsFacade } from '../../payments/payments.facade.js';
import { resolvePaymentDate } from '../../payments/rules/payment-occurred-at.rules.js';
import { assertPaymentTrackingEnabled } from '../../payments/rules/payment-tracking.rules.js';
import { ChangeCertificateClientDto } from '../dto/change-certificate-client.dto.js';
import { ExtendCertificateDto } from '../dto/extend-certificate.dto.js';
import { VoidCertificateDto } from '../dto/void-certificate.dto.js';
import { CertificateRefundMethod } from '../enums/certificate-refund-method.enum.js';
import { CertificateDetailView } from '../interfaces/certificate-detail-view.interface.js';
import {
  clientChangedPayload,
  extendedPayload,
  voidedPayload,
} from '../rules/certificate-audit.rules.js';
import { assertExtendTarget } from '../rules/certificate-extend.rules.js';
import { assertRefundWithinBalance, voidRequestHash } from '../rules/certificate-void.rules.js';
import { CertificateAuditService } from './certificate-audit.service.js';
import { CertificateReadService } from './certificate-read.service.js';
import { VoidOutcome } from '../interfaces/certificate-void-outcome.interface.js';

const TRANSACTION = { maxWait: 5_000, timeout: 30_000 } as const;

/** Manual operations on a certificate: the client, the term, the void. */
@Injectable()
export class CertificateOperationsService {
  constructor(
    private readonly db: DatabaseService,
    private readonly loyalty: LoyaltyFacade,
    private readonly clients: ClientsService,
    private readonly orders: OrdersFacade,
    private readonly payments: PaymentsFacade,
    private readonly locations: LocationService,
    private readonly reads: CertificateReadService,
    private readonly audit: CertificateAuditService,
  ) {}

  /**
   * Links the certificate to another client of the brand, or removes the link (null). A
   * CLIENT_LINKED line with the reason; no notice goes out. 409 CERTIFICATE_VOIDED.
   */
  async changeClient(
    brandId: string,
    accountId: string,
    dto: ChangeCertificateClientDto,
    actor: AuditActor,
  ): Promise<CertificateDetailView> {
    await this.reads.findRow(brandId, accountId);
    const client = dto.clientId
      ? await this.clients.findInBrand(brandId, dto.clientId)
      : null;
    const reason = dto.reason?.trim() || null;
    const outcome = await this.db.$transaction(async (tx) => {
      const before = await this.lockOwned(tx, brandId, accountId);
      const previous = before.clientId
        ? await tx.client.findUnique({
            where: { id: before.clientId },
            select: { firstName: true, lastName: true },
          })
        : null;
      const change = await this.loyalty.changeClient(tx, {
        accountId,
        clientId: client?.id ?? null,
        reason,
        occurredAt: new Date(),
        actor,
      });
      return { before, previous, changed: change.changed };
    }, TRANSACTION);
    if (outcome.changed)
      this.audit.record(
        AuditEvent.CERTIFICATE_CLIENT_CHANGED,
        outcome.before,
        actor,
        clientChangedPayload(outcome.before, outcome.previous, client, reason),
      );
    return this.reads.detail(brandId, accountId);
  }

  /**
   * Moves the last valid day later: not before today, at most 3 years ahead. An expired
   * certificate gets back the balance that burnt and becomes ACTIVE.
   */
  async extend(
    brandId: string,
    accountId: string,
    dto: ExtendCertificateDto,
    actor: AuditActor,
  ): Promise<CertificateDetailView> {
    const account = await this.reads.findRow(brandId, accountId);
    const now = new Date();
    assertExtendTarget(dto.validUntil, this.loyalty.accountDay(account, now));
    const reason = dto.reason.trim();
    const { before, after } = await this.db.$transaction(async (tx) => {
      const locked = await this.lockOwned(tx, brandId, accountId);
      const extended = await this.loyalty.extend(tx, {
        accountId,
        validUntil: dto.validUntil,
        reason,
        occurredAt: now,
        actor,
      });
      return { before: locked, after: extended };
    }, TRANSACTION);
    this.audit.record(
      AuditEvent.CERTIFICATE_EXTENDED,
      before,
      actor,
      extendedPayload(before, after, reason),
    );
    return this.reads.detail(brandId, accountId);
  }

  /**
   * Voids the whole balance, with an optional refund of money recorded as a REFUND of the sale
   * order at the sale location in the same transaction. A retry with the same key returns the
   * first result; a certificate voided already stays as it is (no refund is made).
   */
  async void(
    brandId: string,
    accountId: string,
    dto: VoidCertificateDto,
    actor: AuditActor,
  ): Promise<CertificateDetailView> {
    const account = await this.reads.findRow(brandId, accountId);
    const reason = dto.reason.trim();
    const refund = dto.refund ?? null;
    const amount = refund ? MoneyUtils.decimal(refund.amount) : null;
    const now = new Date();
    let refundAt = now;
    if (refund) {
      assertPaymentTrackingEnabled(
        await this.locations.getPaymentTracking(account.soldLocationId),
      );
      const { timezone } = await this.locations.getLocale(account.soldLocationId);
      refundAt = resolvePaymentDate(refund.occurredAt, timezone, now) ?? now;
    }
    const requestHash = voidRequestHash({
      accountId,
      reason,
      refund: refund
        ? {
            amount: refund.amount,
            method: refund.method,
            occurredAt: refund.occurredAt ?? null,
          }
        : null,
    });
    const outcome = await this.db.$transaction(
      (tx): Promise<VoidOutcome> =>
        this.voidInTransaction(tx, account, {
          brandId,
          reason,
          refund: refund && amount ? { ...refund, amount } : null,
          refundAt,
          now,
          requestHash,
          idempotencyKey: dto.idempotencyKey,
          actor,
        }),
      TRANSACTION,
    );
    if (outcome.changed && outcome.before) {
      if (outcome.refund) this.payments.publish(outcome.refund, actor, null);
      this.audit.record(
        AuditEvent.CERTIFICATE_VOIDED,
        outcome.before,
        actor,
        voidedPayload(
          outcome.before,
          reason,
          amount ? { amount, currency: account.currency } : null,
        ),
      );
    }
    return this.reads.detail(brandId, accountId);
  }

  private async voidInTransaction(
    tx: Prisma.TransactionClient,
    account: Pick<LoyaltyAccount, 'id' | 'soldLocationId' | 'orderId' | 'currency'>,
    command: {
      brandId: string;
      reason: string;
      refund: {
        amount: Prisma.Decimal;
        method: CertificateRefundMethod;
      } | null;
      refundAt: Date;
      now: Date;
      requestHash: string;
      idempotencyKey: string;
      actor: AuditActor;
    },
  ): Promise<VoidOutcome> {
    const { refund } = command;
    let currency = account.currency;
    // Lock order: payment key, sale order, journal, then the certificate.
    if (refund) {
      const replay = await this.payments.lockKeyForReplay(
        tx,
        account.soldLocationId,
        command.idempotencyKey,
        command.requestHash,
      );
      if (replay) return { changed: false, before: null, refund: null };
      currency = (
        await this.orders.lockSaleOrder(tx, account.soldLocationId, account.orderId)
      ).currency;
    }
    const before = await this.lockOwned(tx, command.brandId, account.id);
    if (refund && before.status !== LoyaltyAccountStatus.VOIDED)
      assertRefundWithinBalance(refund.amount, before.balance);
    const voided = await this.loyalty.voidAccount(tx, {
      accountId: account.id,
      reason: command.reason,
      occurredAt: command.now,
      locationId: null,
      actor: command.actor,
    });
    if (!voided.changed) return { changed: false, before, refund: null };
    const change = refund
      ? await this.payments.refund(tx, {
          locationId: account.soldLocationId,
          orderId: account.orderId,
          bookingId: null,
          currency,
          method:
            refund.method === CertificateRefundMethod.CASH
              ? PaymentMethod.CASH
              : PaymentMethod.CARD,
          accountId: null,
          amount: refund.amount,
          occurredAt: command.refundAt,
          reason: command.reason,
          idempotencyKey: command.idempotencyKey,
          requestHash: command.requestHash,
          orderReturnId: null,
          actor: command.actor,
        })
      : null;
    return { changed: true, before, refund: change };
  }

  /** The account locked FOR UPDATE; 404 for an unknown one or another brand's. */
  private async lockOwned(
    tx: Prisma.TransactionClient,
    brandId: string,
    accountId: string,
  ): Promise<LoyaltyAccountWithLocations> {
    const account = (await this.loyalty.lockAccounts(tx, [accountId])).get(
      accountId,
    );
    if (!account || account.brandId !== brandId)
      throw new AppException(
        ErrorCode.CERTIFICATE_NOT_FOUND,
        HttpStatus.NOT_FOUND,
        { accountId },
      );
    return account;
  }
}
