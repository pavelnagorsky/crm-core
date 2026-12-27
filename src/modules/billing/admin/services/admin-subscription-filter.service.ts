import { Injectable } from '@nestjs/common';
import { Prisma, SubscriptionPaymentStatus } from '@prisma/client';
import { AccessService } from '../../../access/services/access.service.js';
import { BrandDirectoryService } from '../../../brand/directory/services/brand-directory.service.js';
import { UserDirectoryService } from '../../../user/directory/services/user-directory.service.js';
import { AdminSubscriptionsRequestDto } from '../../dto/admin-subscriptions-request.dto.js';

/** Turns the admin list filters into the SQL part of the subscription search. */
@Injectable()
export class AdminSubscriptionFilter {
  constructor(
    private readonly brands: BrandDirectoryService,
    private readonly users: UserDirectoryService,
    private readonly accessService: AccessService,
  ) {}

  /** Null when the text search matches no brand. */
  async where(
    dto: AdminSubscriptionsRequestDto,
  ): Promise<Prisma.SubscriptionWhereInput | null> {
    const and: Prisma.SubscriptionWhereInput[] = [];
    if (dto.planCode?.length)
      and.push({ plan: { code: { in: dto.planCode } } });
    if (dto.countryCode?.length)
      and.push({ countryCode: { in: dto.countryCode } });
    if (dto.accessEndsBefore || dto.accessEndsAfter)
      and.push({
        accessEndsAt: {
          lt: dto.accessEndsBefore ? new Date(dto.accessEndsBefore) : undefined,
          gte: dto.accessEndsAfter ? new Date(dto.accessEndsAfter) : undefined,
        },
      });
    if (dto.hasPendingPayment !== undefined) {
      const pending = { status: SubscriptionPaymentStatus.PENDING };
      and.push({
        payments: dto.hasPendingPayment ? { some: pending } : { none: pending },
      });
    }
    if (dto.customPlanRequested !== undefined)
      and.push({
        customPlanRequestedAt: dto.customPlanRequested ? { not: null } : null,
      });
    if (dto.search) {
      const brandIds = await this.searchBrandIds(dto.search);
      if (!brandIds.length) return null;
      and.push({ brandId: { in: brandIds } });
    }
    return { AND: and };
  }

  /** By name, legal name or taxpayer number of the business, by name, email or phone of its owner. */
  async searchBrandIds(search: string): Promise<string[]> {
    const [byBrand, userIds] = await Promise.all([
      this.brands.search(search),
      this.users.findIdsByContact(search),
    ]);
    const byOwner = await this.accessService.findBrandIdsOwnedBy(userIds);
    return [...new Set([...byBrand, ...byOwner])];
  }
}
