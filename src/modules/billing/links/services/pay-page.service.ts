import { HttpStatus, Injectable } from '@nestjs/common';
import {
  PaymentDocumentKind,
  SubscriptionPaymentPurpose,
  SubscriptionPaymentStatus,
} from '@prisma/client';
import { DatabaseService } from '../../../../database/database.service.js';
import { AppException } from '../../../../shared/exceptions/app.exception.js';
import { ErrorCode } from '../../../../shared/validation/error-codes.enum.js';
import { BrandDirectoryService } from '../../../brand/directory/services/brand-directory.service.js';
import { SignedFileUrl } from '../../../files/interfaces/signed-file-url.interface.js';
import { BillingActors } from '../../constants/billing-actors.js';
import { PaymentDocumentService } from '../../documents/services/payment-document.service.js';
import { PaymentLinkState } from '../../enums/payment-link-state.enum.js';
import { PaymentLinkWithPayments } from '../../interfaces/payment-link-with-payments.interface.js';
import { PaymentNextAction } from '../../interfaces/payment-next-action.type.js';
import { BillingLinkService } from '../../mail/services/billing-link.service.js';
import { OnlinePaymentCheckService } from '../../payments/online/services/online-payment-check.service.js';
import { PaymentPageService } from '../../payments/online/services/payment-page.service.js';
import { ProviderOperationService } from '../../payments/online/services/provider-operation.service.js';
import { PaymentLinkService } from '../../payments/services/payment-link.service.js';
import { PaymentNextActionService } from '../../payments/services/payment-next-action.service.js';
import { openPaymentOf } from '../../rules/open-payment.rules.js';
import { paymentLinkState } from '../../rules/payment-link-state.rules.js';
import { SubscriptionService } from '../../subscriptions/services/subscription.service.js';
import { BillingUsageService } from '../../usage/services/billing-usage.service.js';
import { PayPageState } from '../enums/pay-page-state.enum.js';
import { PaymentLinkView } from '../interfaces/payment-link-view.interface.js';
import { PaymentLinkAddressService } from './payment-link-address.service.js';
import { PaymentLinkOfferService } from './payment-link-offer.service.js';

const NOTHING: PaymentLinkView = {
  state: PayPageState.UNAVAILABLE,
  link: null,
  businessName: null,
  isChecking: false,
};

/** The page behind a payment link: anybody who has the link sees what is paid for and pays. */
@Injectable()
export class PayPageService {
  constructor(
    private readonly db: DatabaseService,
    private readonly addresses: PaymentLinkAddressService,
    private readonly links: PaymentLinkService,
    private readonly offers: PaymentLinkOfferService,
    private readonly subscriptions: SubscriptionService,
    private readonly usage: BillingUsageService,
    private readonly brands: BrandDirectoryService,
    private readonly checks: OnlinePaymentCheckService,
    private readonly operations: ProviderOperationService,
    private readonly pages: PaymentPageService,
    private readonly nextActions: PaymentNextActionService,
    private readonly addressBook: BillingLinkService,
    private readonly documents: PaymentDocumentService,
  ) {}

  /** The same answer for every link that does not work: a guess learns nothing. */
  async view(token: string, now = new Date()): Promise<PaymentLinkView> {
    const link = await this.links.findByToken(this.addresses.hash(token));
    if (!link) return NOTHING;
    const [brand] = await this.brands.findMany([link.brandId]);
    if (!brand || brand.deletedAt) return NOTHING;
    const shown = { link, businessName: brand.name };
    switch (paymentLinkState(link, now)) {
      case PaymentLinkState.PAID:
        return { ...shown, state: PayPageState.PAID, isChecking: false };
      case PaymentLinkState.HELD:
        return { ...shown, state: PayPageState.HELD, isChecking: false };
      case PaymentLinkState.ACTIVE:
        break;
      default:
        // It has expired or was switched off while the bank was taking the money.
        return (await this.isMoving(link))
          ? { ...shown, state: PayPageState.READY, isChecking: true }
          : NOTHING;
    }
    if (await this.isMoving(link))
      return { ...shown, state: PayPageState.READY, isChecking: true };
    return (await this.isOnSale(link, now))
      ? { ...shown, state: PayPageState.READY, isChecking: false }
      : NOTHING;
  }

  async pay(
    token: string,
    payerEmail: string | null,
    now = new Date(),
  ): Promise<PaymentNextAction> {
    const link = await this.findActive(token, now);
    const { id, brandId, purpose } = link;
    const actor = BillingActors.payer();
    if (purpose !== SubscriptionPaymentPurpose.OTHER)
      await this.checks.beforeChange(brandId, purpose, actor);
    else {
      const open = openPaymentOf(link);
      if (open) await this.checks.beforeClosing(open, actor);
    }
    const usage = await this.usage.usage(brandId);
    const payment = await this.subscriptions.withLock(
      brandId,
      async (subscription, tx) => {
        const locked = await this.links.find(id, tx);
        assertActive(locked, now);
        const offer = await this.offers.ofLink(
          locked,
          subscription,
          usage,
          tx,
          now,
        );
        return this.offers.request(subscription, offer, id, tx, now);
      },
    );
    await this.pages.open(payment, {
      returnUrl: this.addressBook.afterPayPage(),
      payerEmail,
    });
    return this.nextActions.forPayment(payment);
  }

  /** The payer has come back: the provider is asked now, nobody waits for its notification. */
  async check(token: string): Promise<PaymentLinkView> {
    const link = await this.links.findByToken(this.addresses.hash(token));
    const open = link && openPaymentOf(link);
    if (open) await this.checks.check(open);
    return this.view(token);
  }

  /** The confirmation of what was paid by this link, and nothing else. */
  async document(token: string): Promise<SignedFileUrl> {
    const link = await this.links.findByToken(this.addresses.hash(token));
    const paid = link?.payments.find(
      ({ status }) => status === SubscriptionPaymentStatus.PAID,
    );
    if (!paid)
      throw new AppException(
        ErrorCode.PAYMENT_DOCUMENT_NOT_FOUND,
        HttpStatus.NOT_FOUND,
      );
    return this.documents.open(
      { id: paid.id },
      PaymentDocumentKind.CONFIRMATION,
      paid.id,
    );
  }

  private async findActive(
    token: string,
    now: Date,
  ): Promise<PaymentLinkWithPayments> {
    const link = await this.links.findByToken(this.addresses.hash(token));
    const [brand] = link ? await this.brands.findMany([link.brandId]) : [];
    if (!link || !brand || brand.deletedAt) throw notActive();
    assertActive(link, now);
    return link;
  }

  private async isMoving(link: PaymentLinkWithPayments): Promise<boolean> {
    const open = openPaymentOf(link);
    const page = open && (await this.operations.pageOf(open.id));
    return !!page?.authorizedAt;
  }

  /** The plan, the price and the business are as the link remembers them. */
  private async isOnSale(
    link: PaymentLinkWithPayments,
    now: Date,
  ): Promise<boolean> {
    const [subscription, usage] = await Promise.all([
      this.subscriptions.findByBrandOrThrow(link.brandId),
      this.usage.usage(link.brandId),
    ]);
    try {
      await this.offers.ofLink(link, subscription, usage, this.db, now);
      return true;
    } catch (error) {
      if (error instanceof AppException) return false;
      throw error;
    }
  }
}

function assertActive(link: PaymentLinkWithPayments, now: Date): void {
  if (paymentLinkState(link, now) !== PaymentLinkState.ACTIVE)
    throw notActive();
}

const notActive = () =>
  new AppException(ErrorCode.PAYMENT_LINK_NOT_ACTIVE, HttpStatus.CONFLICT);
