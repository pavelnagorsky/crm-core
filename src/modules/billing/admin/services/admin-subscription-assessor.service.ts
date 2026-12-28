import { Injectable } from '@nestjs/common';
import { AccessService } from '../../../access/services/access.service.js';
import { BrandDirectoryService } from '../../../brand/directory/services/brand-directory.service.js';
import { UserDirectoryService } from '../../../user/directory/services/user-directory.service.js';
import { AdminSubscriptionItem } from '../../interfaces/admin-subscription-item.interface.js';
import { SubscriptionWithPlan } from '../../interfaces/subscription-with-plan.interface.js';
import { SubscriptionPaymentService } from '../../payments/services/subscription-payment.service.js';
import { BillingSettingsService } from '../../settings/services/billing-settings.service.js';
import { SubscriptionAssessmentService } from '../../usage/services/subscription-assessment.service.js';

/** What the admin sees about a subscription: brand, owners, state, limits and usage. */
@Injectable()
export class AdminSubscriptionAssessor {
  constructor(
    private readonly payments: SubscriptionPaymentService,
    private readonly settings: BillingSettingsService,
    private readonly assessment: SubscriptionAssessmentService,
    private readonly brands: BrandDirectoryService,
    private readonly accessService: AccessService,
    private readonly users: UserDirectoryService,
  ) {}

  async items(
    subscriptions: SubscriptionWithPlan[],
    now: Date,
  ): Promise<AdminSubscriptionItem[]> {
    if (!subscriptions.length) return [];
    const brandIds = subscriptions.map((s) => s.brandId);
    const [brands, owners, pending, settings] = await Promise.all([
      this.brands.findMany(brandIds),
      this.accessService.findOwnerIdsByBrands(brandIds),
      this.payments.findPending(brandIds),
      this.settings.get(),
    ]);
    const [people, assessed] = await Promise.all([
      this.users.contacts([...owners.values()].flat()),
      this.assessment.assess(subscriptions, settings, now),
    ]);
    const brandOf = new Map(brands.map((brand) => [brand.id, brand]));
    const personOf = new Map(people.map((person) => [person.id, person]));
    const withPending = new Set(pending.map(({ brandId }) => brandId));

    return subscriptions.map((subscription) => {
      const { brandId } = subscription;
      const brand = brandOf.get(brandId);
      return {
        subscription,
        brandName: brand?.name ?? null,
        brandDeleted: !brand || brand.deletedAt !== null,
        owners: (owners.get(brandId) ?? []).flatMap(
          (id) => personOf.get(id) ?? [],
        ),
        ...assessed.get(brandId)!,
        hasPendingPayment: withPending.has(brandId),
      };
    });
  }
}
