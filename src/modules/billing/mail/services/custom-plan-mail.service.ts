import { Injectable } from '@nestjs/common';
import { Subscription } from '@prisma/client';
import { AccessService } from '../../../access/services/access.service.js';
import { BrandService } from '../../../brand/services/brand.service.js';
import { AdminCustomPlanRequestedNotification } from '../../../notifications/messages/admin-custom-plan-requested.notification.js';
import { UserService } from '../../../user/services/user.service.js';
import { BillingEmail } from '../../interfaces/billing-email.type.js';
import { BillingSettingsService } from '../../settings/services/billing-settings.service.js';
import { BillingUsageService } from '../../usage/services/billing-usage.service.js';
import { BillingEmailFormat } from '../billing-email-format.js';
import { BillingLinkService } from './billing-link.service.js';
import { BillingMailSender } from './billing-mail-sender.service.js';

/** Variant of the admin email when the brand needs «Сеть» and has not asked yet. */
const NEEDED_VARIANT = 'NEEDED';

/** Emails to the platform admin address about the «Сеть» plan. */
@Injectable()
export class CustomPlanMailService {
  constructor(
    private readonly sender: BillingMailSender,
    private readonly links: BillingLinkService,
    private readonly settings: BillingSettingsService,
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

  private async build(
    subscription: Subscription,
    ownerUserId: string | null,
    extra: { variant?: string; comment?: string | null },
  ): Promise<BillingEmail[]> {
    const brandId = subscription.brandId;
    const [settings, brandName, usage, ownerId] = await Promise.all([
      this.settings.get(),
      this.brands.findName(brandId),
      this.usage.usage(brandId),
      ownerUserId ?? this.firstOwnerId(brandId),
    ]);
    if (!settings.adminNotifyEmail || !brandName) return [];
    const owner = ownerId ? await this.users.findById(ownerId) : null;
    const ownerName = [owner?.firstName, owner?.lastName]
      .filter(Boolean)
      .join(' ');
    return this.sender.build(
      [{ email: settings.adminNotifyEmail, firstName: null }],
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
