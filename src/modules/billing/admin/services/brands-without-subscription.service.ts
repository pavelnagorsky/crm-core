import { Injectable } from '@nestjs/common';
import { PaginatedResult } from '../../../../shared/interfaces/paginated-result.interface.js';
import { AccessService } from '../../../access/services/access.service.js';
import { BrandDirectoryService } from '../../../brand/directory/services/brand-directory.service.js';
import { UserDirectoryService } from '../../../user/directory/services/user-directory.service.js';
import { BrandsWithoutSubscriptionRequestDto } from '../../dto/brands-without-subscription-request.dto.js';
import { BrandWithoutSubscription } from '../../interfaces/brand-without-subscription.interface.js';
import { SubscriptionService } from '../../subscriptions/services/subscription.service.js';
import { AdminSubscriptionFilter } from './admin-subscription-filter.service.js';

/** Businesses nobody has started a subscription for: they are open for free and stay out of every other list. */
@Injectable()
export class BrandsWithoutSubscriptionService {
  constructor(
    private readonly subscriptions: SubscriptionService,
    private readonly filter: AdminSubscriptionFilter,
    private readonly brands: BrandDirectoryService,
    private readonly accessService: AccessService,
    private readonly users: UserDirectoryService,
  ) {}

  /** The newest first. */
  async search({
    search,
    page,
    pageSize,
  }: BrandsWithoutSubscriptionRequestDto): Promise<
    PaginatedResult<BrandWithoutSubscription>
  > {
    const [subscribed, brands] = await Promise.all([
      this.subscriptions.findBrandIds(),
      this.brands.findMany(
        search ? await this.filter.searchBrandIds(search) : undefined,
      ),
    ]);
    const found = brands
      .filter(({ id, deletedAt }) => !deletedAt && !subscribed.has(id))
      .sort(
        (a, b) =>
          b.createdAt.getTime() - a.createdAt.getTime() ||
          a.id.localeCompare(b.id),
      );
    const rows = found.slice((page - 1) * pageSize, page * pageSize);
    const owners = await this.accessService.findOwnerIdsByBrands(
      rows.map(({ id }) => id),
    );
    const people = await this.users.contacts([...owners.values()].flat());
    const personOf = new Map(people.map((person) => [person.id, person]));
    return {
      items: rows.map(({ id, name, createdAt }) => ({
        brandId: id,
        brandName: name,
        createdAt,
        owners: (owners.get(id) ?? []).flatMap(
          (userId) => personOf.get(userId) ?? [],
        ),
      })),
      totalItems: found.length,
    };
  }
}
