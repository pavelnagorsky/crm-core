import { HttpStatus, Injectable, Logger } from '@nestjs/common';
import {
  ProviderOperation,
  ProviderOperationState,
  SubscriptionPayment,
  SubscriptionPaymentStatus,
} from '@prisma/client';
import { PaymentCloseReason } from '../../../enums/payment-close-reason.enum.js';
import { AppException } from '../../../../../shared/exceptions/app.exception.js';
import { ErrorCode } from '../../../../../shared/validation/error-codes.enum.js';
import { paymentDescription } from '../../../compute/payment-description.js';
import { RenewalConsentService } from '../../renewals/services/renewal-consent.service.js';
import { PaymentRequestService } from '../../services/payment-request.service.js';
import { OpenedPage } from '../interfaces/opened-page.interface.js';
import { PageOpening } from '../interfaces/page-opening.interface.js';
import { OnlineProviders } from './online-providers.service.js';
import { ProviderOperationService } from './provider-operation.service.js';
import { WebhookAddresses } from './webhook-addresses.service.js';

/** Opens the page of a provider for a payment that is already stored. Never inside a transaction: the call is slow. */
@Injectable()
export class PaymentPageService {
  private readonly logger = new Logger(PaymentPageService.name);

  constructor(
    private readonly providers: OnlineProviders,
    private readonly operations: ProviderOperationService,
    private readonly addresses: WebhookAddresses,
    private readonly requests: PaymentRequestService,
    private readonly renewals: RenewalConsentService,
  ) {}

  /** A page opened before stays as it is. */
  async open(
    payment: SubscriptionPayment,
    opening: PageOpening,
  ): Promise<void> {
    const operation = await this.operations.pageOf(payment.id);
    if (operation?.state === ProviderOperationState.OPEN) return;
    // The page offered again has been paid on meanwhile.
    if (operation?.state === ProviderOperationState.SUCCEEDED)
      throw new AppException(ErrorCode.PAYMENT_JUST_PAID, HttpStatus.CONFLICT);
    try {
      if (operation?.state !== ProviderOperationState.CREATED)
        throw new Error('the payment has no page to open');
      const page = await this.ask(operation, payment, opening);
      if (!(await this.operations.saveOpened(operation.id, page)))
        throw new Error('the payment was closed meanwhile');
    } catch (error) {
      this.logger.error(
        `page of payment ${payment.id} did not open: ${String(error)}`,
      );
      await this.requests.closeOnline(payment, {
        status: SubscriptionPaymentStatus.CANCELED,
        reason: PaymentCloseReason.PageFailed,
      });
      throw new AppException(
        ErrorCode.PAYMENT_PAGE_FAILED,
        HttpStatus.BAD_GATEWAY,
      );
    }
  }

  private async ask(
    { id, providerCode, providerAccount, expiresAt }: ProviderOperation,
    payment: SubscriptionPayment,
    { returnUrl, payerEmail }: PageOpening,
  ): Promise<OpenedPage> {
    const provider = this.providers.find(providerCode, providerAccount);
    if (!provider) throw new Error(`${providerCode} is not set up`);
    return provider.openPage({
      operationId: id,
      amount: payment.amount,
      currency: payment.currency,
      description: paymentDescription(payment),
      expiresAt,
      returnUrl,
      notifyUrl: this.addresses.notify(provider),
      preAuthorizeUrl: this.addresses.preAuthorize(provider),
      payerEmail,
      saveCard: !!(await this.renewals.findAwaited(payment.id)),
    });
  }
}
