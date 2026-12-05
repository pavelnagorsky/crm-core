import { Injectable } from '@nestjs/common';
import { MoneyUtils } from '../../../shared/money/money.utils.js';
import { AuditActor } from '../../audit/interfaces/audit-actor.interface.js';
import { ClientsService } from '../../clients/services/clients.service.js';
import { LocationService } from '../../location/services/location.service.js';
import { AccountOperationsService } from '../../loyalty-cabinet/services/account-operations.service.js';
import { PaymentMethod } from '../../payments/enums/payment-method.enum.js';
import { resolvePaymentDate } from '../../payments/rules/payment-occurred-at.rules.js';
import { isMoneyTracked } from '../../payments/rules/payment-tracking.rules.js';
import { ChangeCertificateClientDto } from '../dto/change-certificate-client.dto.js';
import { ExtendCertificateDto } from '../dto/extend-certificate.dto.js';
import { VoidCertificateDto } from '../dto/void-certificate.dto.js';
import { CertificateRefundMethod } from '../enums/certificate-refund-method.enum.js';
import { CertificateDetailView } from '../interfaces/certificate-detail-view.interface.js';
import { CERTIFICATE_OPERATIONS_POLICY } from '../policies/certificate-operations.policy.js';
import {
  assertRefundMethodByTracking,
  voidRequestHash,
} from '../rules/certificate-void.rules.js';
import { CertificateReadService } from './certificate-read.service.js';

const POLICY = CERTIFICATE_OPERATIONS_POLICY;

/** Manual operations on a certificate: the client, the term, the void (`AccountOperationsService`). */
@Injectable()
export class CertificateOperationsService {
  constructor(
    private readonly operations: AccountOperationsService,
    private readonly clients: ClientsService,
    private readonly locations: LocationService,
    private readonly reads: CertificateReadService,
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
    const client = dto.clientId ? await this.clients.findInBrand(brandId, dto.clientId) : null;
    await this.operations.changeClient(POLICY, {
      brandId,
      accountId,
      client,
      reason: dto.reason?.trim() || null,
      actor,
    });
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
    await this.operations.extend(POLICY, {
      brandId,
      account,
      validUntil: dto.validUntil,
      reason: dto.reason.trim(),
      actor,
    });
    return this.reads.detail(brandId, accountId);
  }

  /**
   * Voids the whole balance, with an optional refund of money (docs/loyalty-stage1-api.md,
   * «Аннулирование»). Where the sale location tracks payments the refund also goes to the payment
   * journal. A retry with the same key returns the first result; a certificate voided already
   * stays as it is.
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
    const method = refund?.method ?? null;
    const now = new Date();
    let refundAt = now;
    if (refund) {
      assertRefundMethodByTracking(
        method,
        isMoneyTracked(await this.locations.getPaymentTracking(account.soldLocationId)),
      );
      const { timezone } = await this.locations.getLocale(account.soldLocationId);
      refundAt = resolvePaymentDate(refund.occurredAt, timezone, now) ?? now;
    }
    await this.operations.voidWithRefund(POLICY, {
      brandId,
      account,
      reason,
      amount: refund ? MoneyUtils.decimal(refund.amount) : null,
      method:
        method && (method === CertificateRefundMethod.CASH ? PaymentMethod.CASH : PaymentMethod.CARD),
      refundAt,
      idempotencyKey: dto.idempotencyKey,
      requestHash: voidRequestHash({
        accountId,
        reason,
        refund: refund
          ? { amount: refund.amount, method, occurredAt: refund.occurredAt ?? null }
          : null,
      }),
      actor,
    });
    return this.reads.detail(brandId, accountId);
  }
}
