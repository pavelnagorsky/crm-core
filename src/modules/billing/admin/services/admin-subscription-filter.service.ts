import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { AccessService } from '../../../access/services/access.service.js';
import { BrandDirectoryService } from '../../../brand/directory/services/brand-directory.service.js';
import { LocationDirectoryService } from '../../../location/directory/services/location-directory.service.js';
import { UserDirectoryService } from '../../../user/directory/services/user-directory.service.js';
import { AdminSubscriptionsRequestDto } from '../../dto/admin-subscriptions-request.dto.js';
import { AWAITS_MANAGER_WHERE } from '../../rules/awaits-manager.rules.js';

/** Turns the admin list filters into the SQL part of the subscription search. */
@Injectable()
export class AdminSubscriptionFilter {
  constructor(
    private readonly brands: BrandDirectoryService,
    private readonly users: UserDirectoryService,
    private readonly accessService: AccessService,
    private readonly locations: LocationDirectoryService,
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
    if (dto.awaitsManager !== undefined) {
      and.push({
        payments: dto.awaitsManager
          ? { some: AWAITS_MANAGER_WHERE }
          : { none: AWAITS_MANAGER_WHERE },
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

  /** By name, legal name or taxpayer number of the business, by name, email or phone of its owner, by phone of a location. */
  async searchBrandIds(search: string): Promise<string[]> {
    const [byBrand, userIds, byLocation] = await Promise.all([
      this.brands.search(search),
      this.users.findIdsByContact(search),
      this.locations.findBrandIdsByPhone(search),
    ]);
    const byOwner = await this.accessService.findBrandIdsOwnedBy(userIds);
    return [...new Set([...byBrand, ...byOwner, ...byLocation])];
  }
}
