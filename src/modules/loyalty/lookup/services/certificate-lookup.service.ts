import { certificateColumns } from '../../rules/certificate-columns.rules.js';
import { HttpStatus, Injectable } from '@nestjs/common';
import { AppException } from '../../../../shared/exceptions/app.exception.js';
import { MoneyUtils } from '../../../../shared/money/money.utils.js';
import { ErrorCode } from '../../../../shared/validation/error-codes.enum.js';
import { ClientsService } from '../../../clients/services/clients.service.js';
import { LocationService } from '../../../location/services/location.service.js';
import { CertificatePaymentTarget } from '../../../orders/interfaces/certificate-payment-target.interface.js';
import { OrderPaymentsFacade } from '../../../orders/order-payments.facade.js';
import { certificateBase } from '../../../payments/rules/certificate-scope.rules.js';
import { CertificateUnusableReason } from '../../enums/certificate-unusable-reason.enum.js';
import { LoyaltyAccountWithLocations } from '../../interfaces/loyalty-account-with-locations.interface.js';
import { LoyaltyFacade } from '../../loyalty.facade.js';
import { CertificateLookupRequestDto } from '../dto/certificate-lookup-request.dto.js';
import { CertificateLookupResult } from '../interfaces/certificate-lookup-result.interface.js';

/**
 * A certificate by a typed code before a payment: its state at the location and, for an order
 * or a visit, how much it may pay there and what happens to its client. Lives outside
 * LoyaltyModule: it reads orders, which depend on loyalty.
 */
@Injectable()
export class CertificateLookupService {
  constructor(
    private readonly loyalty: LoyaltyFacade,
    private readonly orderPayments: OrderPaymentsFacade,
    private readonly locations: LocationService,
    private readonly clients: ClientsService,
  ) {}

  /** 404 CERTIFICATE_NOT_FOUND for an unknown code of the brand; 404 for an unknown order or booking. */
  async lookup(
    locationId: string,
    query: CertificateLookupRequestDto,
  ): Promise<CertificateLookupResult> {
    const { brandId } = await this.locations.findById(locationId);
    const account = await this.loyalty.findCertificateByCode(
      brandId,
      query.code,
    );
    if (!account)
      throw new AppException(
        ErrorCode.CERTIFICATE_NOT_FOUND,
        HttpStatus.NOT_FOUND,
      );
    const target =
      query.orderId || query.bookingId
        ? await this.orderPayments.certificateTarget(locationId, {
            orderId: query.orderId,
            bookingId: query.bookingId,
          })
        : null;
    const now = new Date();
    const scopeBase = target
      ? certificateBase(certificateColumns(account), target.base)
      : null;
    const unusableReason =
      this.loyalty.unusableReason(account, locationId, now) ??
      (scopeBase?.isZero() ? CertificateUnusableReason.WRONG_SCOPE : null);
    const maxAmount =
      scopeBase && !unusableReason
        ? MoneyUtils.decimal(account.balance).lessThan(scopeBase)
          ? account.balance
          : scopeBase
        : MoneyUtils.decimal(0);
    return {
      certificate: {
        account,
        code: this.loyalty.formatCode(account.code!),
        expiringSoon: this.loyalty.isExpiringSoon(account, now),
        client: account.clientId
          ? await this.clients.findById(account.clientId)
          : null,
      },
      unusableReason,
      maxAmount: MoneyUtils.format(maxAmount),
      ...this.clientLink(account, target),
    };
  }

  private clientLink(
    account: Pick<LoyaltyAccountWithLocations, 'clientId'>,
    target: CertificatePaymentTarget | null,
  ): Pick<CertificateLookupResult, 'linkOnPayment' | 'linkedToOtherClient'> {
    const orderClientId = target?.clientId ?? null;
    return {
      linkOnPayment: !account.clientId && orderClientId !== null,
      linkedToOtherClient:
        account.clientId !== null &&
        orderClientId !== null &&
        account.clientId !== orderClientId,
    };
  }
}
