import { Injectable } from '@nestjs/common';
import { PlatformBusinessStage } from '@prisma/client';
import { DatabaseService } from '../../../database/database.service.js';
import { AccessService } from '../../access/services/access.service.js';
import { BillingDirectoryService } from '../../billing/directory/services/billing-directory.service.js';
import { BrandDirectoryService } from '../../brand/directory/services/brand-directory.service.js';
import { DirectoryLocation } from '../../location/directory/interfaces/directory-location.interface.js';
import { primaryLocation } from '../../location/directory/rules/primary-location.js';
import { LocationDirectoryService } from '../../location/directory/services/location-directory.service.js';
import { PlatformActivityFacade } from '../../platform-activity/platform-activity.facade.js';
import { StaffDirectoryService } from '../../staff/directory/services/staff-directory.service.js';
import { UserDirectoryService } from '../../user/directory/services/user-directory.service.js';
import { PlatformBusinessRow } from '../interfaces/platform-business-row.interface.js';
import { cityName } from '../rules/city-name.js';
import { pickContact } from '../rules/pick-contact.js';
import { primaryAction } from '../rules/primary-action.js';
import { subscriptionMark } from '../rules/subscription-mark.js';

/**
 * Businesses with everything the admin panel shows in a row. There are hundreds of them, so the rows are built whole
 * and filtered in memory; the number of queries does not depend on the number of businesses.
 */
@Injectable()
export class PlatformBusinessRowsService {
  constructor(
    private readonly db: DatabaseService,
    private readonly brands: BrandDirectoryService,
    private readonly locations: LocationDirectoryService,
    private readonly staff: StaffDirectoryService,
    private readonly access: AccessService,
    private readonly users: UserDirectoryService,
    private readonly billing: BillingDirectoryService,
    private readonly activity: PlatformActivityFacade,
  ) {}

  /** Deleted and test businesses included. Without ids: all. */
  async load(
    brandIds?: string[],
    now = new Date(),
  ): Promise<PlatformBusinessRow[]> {
    const brands = await this.brands.findMany(brandIds);
    const ids = brands.map((brand) => brand.id);
    const [states, profiles, locations, staff, owners, subscriptions] =
      await Promise.all([
        this.activity.states(ids),
        this.db.platformBusinessProfile.findMany({
          where: { brandId: { in: ids } },
        }),
        this.locations.byBrands(ids),
        this.staff.countsByBrands(ids),
        this.access.findOwnerIdsByBrands(ids),
        this.billing.stateByBrands(ids, now),
      ]);
    const contacts = await this.users.contacts(
      [...owners.values()].map(([first]) => first),
    );
    const userById = new Map(contacts.map((user) => [user.id, user]));
    const profileByBrand = new Map(profiles.map((row) => [row.brandId, row]));
    const locationsByBrand = new Map<string, DirectoryLocation[]>();
    for (const location of locations)
      locationsByBrand.set(location.brandId, [
        ...(locationsByBrand.get(location.brandId) ?? []),
        location,
      ]);

    return brands.map((brand) => {
      const own = locationsByBrand.get(brand.id) ?? [];
      const primary = primaryLocation(own);
      const profile = profileByBrand.get(brand.id) ?? null;
      const owner = userById.get(owners.get(brand.id)?.[0] ?? '') ?? null;
      const activity = states.get(brand.id) ?? null;
      const stage = activity?.stage ?? PlatformBusinessStage.NOT_LAUNCHED;
      const subscription = subscriptions.get(brand.id) ?? null;
      const mark = subscriptionMark(subscription);
      return {
        ...brand,
        activity,
        stage,
        profile,
        businessType: primary?.businessType ?? null,
        city: cityName(primary?.city),
        locations: own,
        staff: staff.get(brand.id) ?? { people: 0, devices: 0 },
        owner,
        contact: pickContact(profile, owner, own),
        subscription,
        subscriptionMark: mark,
        primaryAction: primaryAction({
          isDeleted: brand.deletedAt !== null,
          stage,
          mark,
          subscription,
        }),
      };
    });
  }
}
