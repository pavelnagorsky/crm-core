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
import {
  CertificateClientChanged,
  CertificateExtended,
  CertificateVoided,
} from '../../loyalty/events/loyalty.events.js';
import { LoyaltyFacade } from '../../loyalty/loyalty.facade.js';
import { LoyaltyAccountWithLocations } from '../../loyalty/interfaces/loyalty-account-with-locations.interface.js';
import { OrdersFacade } from '../../orders/orders.facade.js';
import { StaffEarningsService } from '../../payroll/earnings/services/staff-earnings.service.js';
import { PaymentMethod } from '../../payments/enums/payment-method.enum.js';
import { PaymentsFacade } from '../../payments/payments.facade.js';
import { resolvePaymentDate } from '../../payments/rules/payment-occurred-at.rules.js';
import { isMoneyTracked } from '../../payments/rules/payment-tracking.rules.js';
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
import {
  assertRefundMethodByTracking,
  assertRefundWithinBalance,
  voidRequestHash,
} from '../rules/certificate-void.rules.js';
import { CertificateEventsService } from './certificate-events.service.js';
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
    private readonly events: CertificateEventsService,
    private readonly earnings: StaffEarningsService,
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
    await this.db.$transaction(async (tx) => {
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
      if (change.changed)
        await this.events.publish(
          tx,
          CertificateClientChanged,
          { accountId, clientId: client?.id ?? null },
          AuditEvent.CERTIFICATE_CLIENT_CHANGED,
          before,
          actor,
          clientChangedPayload(before, previous, client, reason),
        );
    }, TRANSACTION);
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
    await this.db.$transaction(async (tx) => {
      const before = await this.lockOwned(tx, brandId, accountId);
      const after = await this.loyalty.extend(tx, {
        accountId,
        validUntil: dto.validUntil,
        reason,
        occurredAt: now,
        actor,
      });
      await this.events.publish(
        tx,
        CertificateExtended,
        { accountId, validUntil: dto.validUntil },
        AuditEvent.CERTIFICATE_EXTENDED,
        before,
        actor,
        extendedPayload(before, after, reason),
      );
    }, TRANSACTION);
    return this.reads.detail(brandId, accountId);
  }

  /**
   * Voids the whole balance, with an optional refund of money (docs/loyalty-stage1-api.md,
   * «Аннулирование»). The refund amount is written on the VOID line, dated the refund day, with
   * payment tracking on or off. Where the sale location tracks payments the refund also goes to
   * the payment journal as a REFUND of the sale order in the same transaction. A retry with the
   * same key returns the first result; a certificate voided already stays as it is.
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
    const method = refund?.method ?? null;
    const now = new Date();
    let refundAt = now;
    if (refund) {
      assertRefundMethodByTracking(
        method,
        isMoneyTracked(
          await this.locations.getPaymentTracking(account.soldLocationId),
        ),
      );
      const { timezone } = await this.locations.getLocale(
        account.soldLocationId,
      );
      refundAt = resolvePaymentDate(refund.occurredAt, timezone, now) ?? now;
    }
    const requestHash = voidRequestHash({
      accountId,
      reason,
      refund: refund
        ? {
            amount: refund.amount,
            method,
            occurredAt: refund.occurredAt ?? null,
          }
        : null,
    });
    await this.db.$transaction(async (tx): Promise<VoidOutcome> => {
      const result = await this.voidInTransaction(tx, account, {
        brandId,
        reason,
        refund: amount ? { amount, method } : null,
        refundAt,
        now,
        requestHash,
        idempotencyKey: dto.idempotencyKey,
        actor,
      });
      if (result.changed && result.before)
        await this.events.publish(
          tx,
          CertificateVoided,
          { accountId },
          AuditEvent.CERTIFICATE_VOIDED,
          result.before,
          actor,
          voidedPayload(
            result.before,
            reason,
            amount ? { amount, currency: account.currency } : null,
          ),
        );
      return result;
    }, TRANSACTION);
    return this.reads.detail(brandId, accountId);
  }

  private async voidInTransaction(
    tx: Prisma.TransactionClient,
    account: Pick<
      LoyaltyAccount,
      'id' | 'soldLocationId' | 'orderId' | 'orderItemId' | 'currency'
    >,
    command: {
      brandId: string;
      reason: string;
      /** method null: the sale location does not track payments, the journal is not touched. */
      refund: {
        amount: Prisma.Decimal;
        method: CertificateRefundMethod | null;
      } | null;
      refundAt: Date;
      now: Date;
      requestHash: string;
      idempotencyKey: string;
      actor: AuditActor;
    },
  ): Promise<VoidOutcome> {
    const { refund } = command;
    const method = refund?.method ?? null;
    let currency = account.currency;
    // Lock order: payment key, sale order, journal, then the certificate.
    if (method) {
      const replay = await this.payments.lockKeyForReplay(
        tx,
        account.soldLocationId,
        command.idempotencyKey,
        command.requestHash,
      );
      if (replay) return { changed: false, before: null };
      currency = (
        await this.orders.lockSaleOrder(
          tx,
          account.soldLocationId,
          account.orderId,
        )
      ).currency;
    }
    const before = await this.lockOwned(tx, command.brandId, account.id);
    if (refund && before.status !== LoyaltyAccountStatus.VOIDED)
      assertRefundWithinBalance(refund.amount, before.balance);
    const voided = await this.loyalty.voidAccount(tx, {
      accountId: account.id,
      reason: command.reason,
      occurredAt: refund ? command.refundAt : command.now,
      refundAmount: refund?.amount ?? null,
      locationId: null,
      actor: command.actor,
    });
    if (!voided.changed) return { changed: false, before };
    // The seller loses the refunded share of the commission; without money back it stays.
    if (refund)
      await this.earnings.reverseForLoyaltyRefund(
        {
          orderItemId: account.orderItemId,
          refundAmount: refund.amount,
          occurredAt: command.refundAt,
          reason: command.reason,
          actor: command.actor,
        },
        tx,
      );
    if (refund && method)
      await this.payments.refund(tx, {
        locationId: account.soldLocationId,
        orderId: account.orderId,
        bookingId: null,
        currency,
        method:
          method === CertificateRefundMethod.CASH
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
      });
    return { changed: true, before };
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
