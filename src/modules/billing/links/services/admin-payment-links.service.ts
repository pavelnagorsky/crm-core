import { HttpStatus, Injectable, NotFoundException } from '@nestjs/common';
import { SubscriptionPaymentPurpose } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { DatabaseService } from '../../../../database/database.service.js';
import { AppException } from '../../../../shared/exceptions/app.exception.js';
import { PaginatedResult } from '../../../../shared/interfaces/paginated-result.interface.js';
import { ErrorCode } from '../../../../shared/validation/error-codes.enum.js';
import { BrandDirectoryService } from '../../../brand/directory/services/brand-directory.service.js';
import { BillingActors } from '../../constants/billing-actors.js';
import { LinkRevokeReason } from '../../enums/link-revoke-reason.enum.js';
import { PaymentLinkState } from '../../enums/payment-link-state.enum.js';
import { PaymentLinkWithPayments } from '../../interfaces/payment-link-with-payments.interface.js';
import { OnlinePaymentCheckService } from '../../payments/online/services/online-payment-check.service.js';
import { OnlineProviders } from '../../payments/online/services/online-providers.service.js';
import { PaymentLinkService } from '../../payments/services/payment-link.service.js';
import { PaymentRequestService } from '../../payments/services/payment-request.service.js';
import { openPaymentOf } from '../../rules/open-payment.rules.js';
import { paymentLinkState } from '../../rules/payment-link-state.rules.js';
import { SubscriptionService } from '../../subscriptions/services/subscription.service.js';
import { BillingUsageService } from '../../usage/services/billing-usage.service.js';
import { PaymentLinkTermsMapper } from '../compute/payment-link-terms.mapper.js';
import { PAYMENT_LINK_LIFETIME_MS } from '../constants/payment-link-lifetime.js';
import { CreatePaymentLinkDto } from '../dto/create-payment-link.dto.js';
import { PaymentLinksRequestDto } from '../dto/payment-links-request.dto.js';
import { PreviewPaymentLinkDto } from '../dto/preview-payment-link.dto.js';
import { AdminPaymentLink } from '../interfaces/admin-payment-link.interface.js';
import { PaymentLinkOffer } from '../interfaces/payment-link-offer.type.js';
import { PaymentLinkPreview } from '../interfaces/payment-link-preview.interface.js';
import { PaymentLinkAddressService } from './payment-link-address.service.js';
import { PaymentLinkOfferService } from './payment-link-offer.service.js';

const FINISHED = [PaymentLinkState.PAID, PaymentLinkState.HELD];

/** «Ссылка на оплату»: an administrator makes it, copies it again, switches it off. */
@Injectable()
export class AdminPaymentLinksService {
  constructor(
    private readonly db: DatabaseService,
    private readonly subscriptions: SubscriptionService,
    private readonly usage: BillingUsageService,
    private readonly offers: PaymentLinkOfferService,
    private readonly links: PaymentLinkService,
    private readonly requests: PaymentRequestService,
    private readonly checks: OnlinePaymentCheckService,
    private readonly providers: OnlineProviders,
    private readonly addresses: PaymentLinkAddressService,
    private readonly brands: BrandDirectoryService,
  ) {}

  async preview(
    { brandId, ...choice }: PreviewPaymentLinkDto,
    now = new Date(),
  ): Promise<PaymentLinkPreview> {
    await this.assertAlive(brandId);
    const offer = await this.offers.offer(
      await this.subscriptions.findByBrandOrThrow(brandId),
      choice,
      await this.usage.usage(brandId),
      this.db,
      now,
    );
    const active =
      choice.purpose === SubscriptionPaymentPurpose.OTHER
        ? null
        : await this.links.findActive(brandId, choice.purpose, now);
    return {
      terms: PaymentLinkTermsMapper.of(offer),
      expiresAt: expiryOf(offer, now),
      canPayOnline: this.providers.forSale(offer.price) !== null,
      active: active && this.present(active, null, now),
    };
  }

  /** Another link for the plan or for the AI takes the place of the one before; services of ours are apart. */
  async create(
    { brandId, expectedAmount, ...choice }: CreatePaymentLinkDto,
    adminId: string,
    now = new Date(),
  ): Promise<AdminPaymentLink> {
    const actor = BillingActors.admin(adminId);
    await this.assertAlive(brandId);
    const usage = await this.usage.usage(brandId);
    const link = await this.subscriptions.withLock(
      brandId,
      async (subscription, tx) => {
        const offer = await this.offers.offer(
          subscription,
          choice,
          usage,
          tx,
          now,
        );
        if (!offer.price.amount.eq(expectedAmount))
          throw new AppException(
            ErrorCode.PAYMENT_QUOTE_CHANGED,
            HttpStatus.CONFLICT,
          );
        this.providers.forSaleOrThrow(offer.price);
        if (offer.purpose !== SubscriptionPaymentPurpose.OTHER)
          await this.links.revokeAll(
            subscription,
            offer.purpose,
            LinkRevokeReason.Replaced,
            actor,
            tx,
            now,
          );
        const id = randomUUID();
        return this.links.create(
          {
            ...PaymentLinkTermsMapper.of(offer),
            id,
            subscriptionId: subscription.id,
            brandId,
            tokenHash: this.addresses.hashOf(id),
            expiresAt: expiryOf(offer, now),
            createdById: adminId,
          },
          actor,
          tx,
        );
      },
    );
    return this.withBrand(link, now);
  }

  async search(
    { brandId, page, pageSize }: PaymentLinksRequestDto,
    now = new Date(),
  ): Promise<PaginatedResult<AdminPaymentLink>> {
    const { items, totalItems } = await this.links.search(
      { brandId },
      { skip: (page - 1) * pageSize, take: pageSize },
    );
    const brands = await this.brands.findMany(items.map((it) => it.brandId));
    const names = new Map(brands.map(({ id, name }) => [id, name]));
    return {
      items: items.map((link) =>
        this.present(link, names.get(link.brandId) ?? null, now),
      ),
      totalItems,
    };
  }

  async revoke(
    id: string,
    adminId: string,
    now = new Date(),
  ): Promise<AdminPaymentLink> {
    const actor = BillingActors.admin(adminId);
    const seen = await this.links.find(id);
    const open = openPaymentOf(seen);
    if (open) await this.checks.beforeClosing(open, actor);
    await this.subscriptions.withLock(seen.brandId, async (_, tx) => {
      const link = await this.links.find(id, tx);
      if (FINISHED.includes(paymentLinkState(link, now)))
        throw new AppException(
          ErrorCode.PAYMENT_LINK_NOT_ACTIVE,
          HttpStatus.CONFLICT,
        );
      await this.requests.closeLink(link, actor, tx, now);
    });
    return this.withBrand(await this.links.find(id), now);
  }

  private async withBrand(
    link: PaymentLinkWithPayments,
    now: Date,
  ): Promise<AdminPaymentLink> {
    const [brand] = await this.brands.findMany([link.brandId]);
    return this.present(link, brand?.name ?? null, now);
  }

  private present(
    link: PaymentLinkWithPayments,
    brandName: string | null,
    now: Date,
  ): AdminPaymentLink {
    const state = paymentLinkState(link, now);
    return {
      link,
      state,
      url: state === PaymentLinkState.ACTIVE ? this.addresses.url(link) : null,
      brandName,
    };
  }

  private async assertAlive(brandId: string): Promise<void> {
    const [brand] = await this.brands.findMany([brandId]);
    if (!brand || brand.deletedAt)
      throw new NotFoundException('Business not found');
  }
}

/** The price of a bigger pack goes down when the first of its months ends. */
function expiryOf(offer: PaymentLinkOffer, now: Date): Date {
  const week = new Date(now.getTime() + PAYMENT_LINK_LIFETIME_MS);
  const validUntil =
    offer.purpose === SubscriptionPaymentPurpose.AI_CLIENT_BOOKING
      ? offer.quote.validUntil
      : null;
  return validUntil && validUntil < week ? validUntil : week;
}
