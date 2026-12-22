import { Injectable } from '@nestjs/common';
import { ServiceStatus } from '@prisma/client';
import { DatabaseService } from '../../../../database/database.service.js';
import { ACTIVE_LOCATION_WHERE } from '../../../../shared/database/fragments/active-business.where.js';
import { ServiceIntervalCategory } from '../interfaces/service-interval-category.interface.js';
import { ServiceIntervalCoverage } from '../interfaces/service-interval-coverage.interface.js';
import { ServiceTitle } from '../interfaces/service-title.interface.js';

const NO_CATEGORY = 'Без категории';

/** «Напомнить о повторе» of services, read by the mailings module (docs/mailings-api.md, section 3.5). */
@Injectable()
export class ServiceIntervalReadService {
  constructor(private readonly db: DatabaseService) {}

  /** Categories and their services in catalog order; services without a category come last. */
  async catalog(locationId: string): Promise<ServiceIntervalCategory[]> {
    const where = { location: ACTIVE_LOCATION_WHERE, locationId };
    const [categories, services] = await Promise.all([
      this.db.serviceCategory.findMany({
        where,
        select: { id: true, name: true },
        orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
      }),
      this.db.service.findMany({
        where,
        select: {
          id: true,
          title: true,
          status: true,
          categoryId: true,
          repeatIntervalDays: true,
        },
        orderBy: [{ sortOrder: 'asc' }, { title: 'asc' }],
      }),
    ]);
    const known = new Set(categories.map((category) => category.id));
    const row = ({ id, title, status, repeatIntervalDays }: (typeof services)[number]) => ({
      id,
      title,
      status,
      repeatIntervalDays,
    });
    const result: ServiceIntervalCategory[] = categories
      .map((category) => ({
        id: category.id,
        name: category.name,
        services: services.filter((service) => service.categoryId === category.id).map(row),
      }))
      .filter((category) => category.services.length > 0);
    const orphans = services.filter(
      (service) => service.categoryId === null || !known.has(service.categoryId),
    );
    if (orphans.length) result.push({ id: null, name: NO_CATEGORY, services: orphans.map(row) });
    return result;
  }

  /** Active services of the locations, and how many of them have an interval. */
  async coverage(locationIds: readonly string[]): Promise<ServiceIntervalCoverage> {
    const where = {
      location: ACTIVE_LOCATION_WHERE,
      locationId: { in: [...locationIds] },
      status: ServiceStatus.ACTIVE,
    };
    const [total, withInterval] = await Promise.all([
      this.db.service.count({ where }),
      this.db.service.count({ where: { ...where, repeatIntervalDays: { not: null } } }),
    ]);
    return { withInterval, total };
  }

  /**
   * The service a test mailing names: the first active service of the location with an interval
   * in catalog order, otherwise the first active one; null when the location has none.
   */
  async sample(locationId: string): Promise<ServiceTitle | null> {
    const where = {
      location: ACTIVE_LOCATION_WHERE,
      locationId,
      status: ServiceStatus.ACTIVE,
    };
    const orderBy = [
      { category: { sortOrder: 'asc' as const } },
      { sortOrder: 'asc' as const },
      { title: 'asc' as const },
    ];
    const select = { id: true, locationId: true, title: true };
    return (
      (await this.db.service.findFirst({
        where: { ...where, repeatIntervalDays: { not: null } },
        select,
        orderBy,
      })) ?? (await this.db.service.findFirst({ where, select, orderBy }))
    );
  }

  /** Services of the locations by id; ids outside them are absent. */
  async titles(
    locationIds: readonly string[],
    ids: readonly string[],
  ): Promise<ServiceTitle[]> {
    if (!ids.length) return [];
    return this.db.service.findMany({
      where: {
        location: ACTIVE_LOCATION_WHERE,
        locationId: { in: [...locationIds] },
        id: { in: [...ids] },
      },
      select: { id: true, locationId: true, title: true },
    });
  }
}
