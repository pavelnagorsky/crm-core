import { Injectable } from '@nestjs/common';
import { Subscription } from '@prisma/client';
import { SubscriptionPriceAgreedNotification } from '../../../notifications/messages/subscription-price-agreed.notification.js';
import { SubscriptionWithPlan } from '../../interfaces/subscription-with-plan.interface.js';
import { ownPriceOf } from '../../rules/own-price.rules.js';
import { AccessService } from '../../../access/services/access.service.js';
import { BrandService } from '../../../brand/services/brand.service.js';
import { AdminCustomPlanRequestedNotification } from '../../../notifications/messages/admin-custom-plan-requested.notification.js';
import { UserService } from '../../../user/services/user.service.js';
import { BillingEmail } from '../../interfaces/billing-email.type.js';
import { BillingUsageService } from '../../usage/services/billing-usage.service.js';
import { BillingEmailFormat } from '../billing-email-format.js';
import { BillingLinkService } from './billing-link.service.js';
import { BillingMailSender } from './billing-mail-sender.service.js';

/** Variant of the admin email when the brand needs «Сеть» and has not asked yet. */
const NEEDED_VARIANT = 'NEEDED';

/** Emails about the «Сеть» plan: a request to Klendo, the agreed price to the owners. */
@Injectable()
export class CustomPlanMailService {
  constructor(
    private readonly sender: BillingMailSender,
    private readonly links: BillingLinkService,
    private readonly brands: BrandService,
    private readonly users: UserService,
    private readonly usage: BillingUsageService,
    private readonly accessService: AccessService,
  ) {}

  /** The owner left a request. */
  requested(
    subscription: Subscription,
    ownerUserId: string | null,
    comment: string | null,
  ): Promise<BillingEmail[]> {
    return this.build(subscription, ownerUserId, { comment });
  }

  /** The trial-ending notice told the owners that no standard plan fits, and no request is open. */
  needed(subscription: Subscription): Promise<BillingEmail[]> {
    return this.build(subscription, null, { variant: NEEDED_VARIANT });
  }

  /** The owners may pay; nothing when the price has been taken back meanwhile. */
  async priceAgreed(
    subscription: SubscriptionWithPlan,
  ): Promise<BillingEmail[]> {
    const { brandId, timezone, plan, billingPeriod, customCurrency } =
      subscription;
    const price = ownPriceOf(subscription);
    const brandName = await this.brands.findName(brandId);
    if (!brandName || !plan || !price || !customCurrency) return [];
    return this.sender.build(
      await this.sender.owners(brandId),
      {
        brandId,
        brandName,
        recipientFirstName: null,
        timezone,
        actionLink: this.links.billing(brandId),
        planName: plan.name,
        billingPeriod,
        amount: BillingEmailFormat.money(price, customCurrency),
      },
      (to, d) => new SubscriptionPriceAgreedNotification(to, d),
    );
  }

  private async build(
    subscription: Subscription,
    ownerUserId: string | null,
    extra: { variant?: string; comment?: string | null },
  ): Promise<BillingEmail[]> {
    const brandId = subscription.brandId;
    const [brandName, usage, ownerId] = await Promise.all([
      this.brands.findName(brandId),
      this.usage.usage(brandId),
      ownerUserId ?? this.firstOwnerId(brandId),
    ]);
    if (!brandName) return [];
    const owner = ownerId ? await this.users.findById(ownerId) : null;
    const ownerName = [owner?.firstName, owner?.lastName]
      .filter(Boolean)
      .join(' ');
    return this.sender.build(
      this.sender.admins(),
      {
        brandId,
        brandName,
        recipientFirstName: null,
        timezone: subscription.timezone,
        actionLink: this.links.adminSubscription(brandId),
        ownerName: ownerName || null,
        ownerEmail: owner?.email ?? null,
        ownerPhone: owner?.phone ?? null,
        staffCount: usage.staff,
        locationCount: usage.locations,
        lastDay: BillingEmailFormat.lastMoment(subscription.accessEndsAt),
        ...extra,
      },
      (to, d) => new AdminCustomPlanRequestedNotification(to, d),
    );
  }

  private async firstOwnerId(brandId: string): Promise<string | null> {
    const owners = await this.accessService.findOwnerIdsByBrands([brandId]);
    return owners.get(brandId)?.[0] ?? null;
  }
}
