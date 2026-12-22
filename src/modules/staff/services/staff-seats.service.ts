import { Injectable } from '@nestjs/common';
import { Prisma, StaffStatus } from '@prisma/client';
import { DatabaseService } from '../../../database/database.service.js';
import { ACTIVE_LOCATION_WHERE } from '../../../shared/database/fragments/active-business.where.js';
import { BillingFacade } from '../../billing/billing.facade.js';
import { UsageResource } from '../../billing/enums/usage-resource.enum.js';

/** Plan seats of staff cards (docs/resources-rental-tech.md, 3.1): any kind with at least one service. */
@Injectable()
export class StaffSeatsService {
  constructor(
    private readonly db: DatabaseService,
    private readonly billing: BillingFacade,
  ) {}

  /**
   * Billing seats: active cards with at least one service, people and resources alike (docs/resources-rental-tech.md,
   * 3.1). A card without services (an administrator, the owner) takes no seat.
   */
  countActiveSeats(
    brandId: string,
    tx: Prisma.TransactionClient = this.db,
  ): Promise<number> {
    return tx.staff.count({
      where: {
        status: StaffStatus.ACTIVE,
        staffServices: { some: {} },
        location: { ...ACTIVE_LOCATION_WHERE, brandId },
      },
    });
  }

  /** Seats of several brands at once (admin lists); brands without staff are absent. */
  async countActiveSeatsByBrands(
    brandIds: string[],
  ): Promise<Map<string, number>> {
    if (!brandIds.length) return new Map();
    const rows = await this.db.staff.findMany({
      where: {
        status: StaffStatus.ACTIVE,
        staffServices: { some: {} },
        location: { ...ACTIVE_LOCATION_WHERE, brandId: { in: brandIds } },
      },
      select: { location: { select: { brandId: true } } },
    });
    const counts = new Map<string, number>();
    for (const row of rows)
      counts.set(
        row.location.brandId,
        (counts.get(row.location.brandId) ?? 0) + 1,
      );
    return counts;
  }

  /** PLAN_STAFF_LIMIT_REACHED unless `added` more cards with services fit the plan. */
  assertAvailable(
    brandId: string,
    tx: Prisma.TransactionClient,
    added = 1,
  ): Promise<void> {
    if (added <= 0) return Promise.resolve();
    return this.billing.assertUsageIncreaseAllowed(
      brandId,
      UsageResource.STAFF,
      async () => (await this.countActiveSeats(brandId, tx)) + added - 1,
      tx,
    );
  }
}
