import { HttpStatus, Injectable, NotFoundException } from '@nestjs/common';
import {
  LocationFeature,
  Prisma,
  ServiceKind,
  ServiceStatus,
  StaffStatus,
} from '@prisma/client';
import { DatabaseService } from '../../../../database/database.service.js';
import { ACTIVE_LOCATION_WHERE } from '../../../../shared/database/fragments/active-business.where.js';
import { AppException } from '../../../../shared/exceptions/app.exception.js';
import { ErrorCode } from '../../../../shared/validation/error-codes.enum.js';
import { BOOKING_SERVICE_SELECT } from '../constants/booking-catalog.select.js';
import { ServiceFilter } from '../interfaces/service-filter.interface.js';
import { ServiceForCatalog } from '../interfaces/service-for-catalog.interface.js';
import { ServicePriceEntry } from '../interfaces/service-price-entry.interface.js';
import { ServiceWithImage } from '../interfaces/service-with-image.interface.js';
import { ServiceWithStaffCount } from '../interfaces/service-with-staff-count.interface.js';
import { ServiceMediaCounts } from '../interfaces/service-media-counts.interface.js';
import { ServiceLineTiming } from '../interfaces/service-line-timing.interface.js';

const serviceViewInclude = {
  imageFile: true,
  _count: { select: { staffServices: true } },
} satisfies Prisma.ServiceInclude;

const serviceCatalogInclude = {
  imageFile: true,
  category: { select: { name: true } },
  _count: { select: { staffServices: true } },
} satisfies Prisma.ServiceInclude;

/** A service a guest can book online: active and with somebody to perform it. */
const BOOKABLE_SERVICE_WHERE = {
  location: ACTIVE_LOCATION_WHERE,
  status: ServiceStatus.ACTIVE,
  staffServices: { some: { staff: { status: StaffStatus.ACTIVE } } },
} satisfies Prisma.ServiceWhereInput;

/** What the online form offers in an open location: with somebody who takes online bookings, a class only with classes on. */
const OFFERED_ONLINE_WHERE = {
  location: ACTIVE_LOCATION_WHERE,
  status: ServiceStatus.ACTIVE,
  staffServices: {
    some: { staff: { status: StaffStatus.ACTIVE, onlineBooking: true } },
  },
  OR: [
    { kind: { not: ServiceKind.GROUP } },
    { location: { features: { has: LocationFeature.GROUPS } } },
  ],
} satisfies Prisma.ServiceWhereInput;

@Injectable()
export class ServiceReadService {
  constructor(private readonly db: DatabaseService) {}

  async findById(
    locationId: string,
    serviceId: string,
  ): Promise<ServiceWithStaffCount> {
    const service = await this.db.service.findUnique({
      where: { location: ACTIVE_LOCATION_WHERE, id: serviceId, locationId },
      include: serviceViewInclude,
    });
    if (!service) throw new NotFoundException('Service not found');
    return service;
  }

  /** Length rules and buffers of services in any status; unknown ids are skipped. */
  findLineTimings(
    locationId: string,
    serviceIds: readonly string[],
  ): Promise<ServiceLineTiming[]> {
    if (serviceIds.length === 0) return Promise.resolve([]);
    return this.db.service.findMany({
      where: { locationId, id: { in: [...new Set(serviceIds)] } },
      select: {
        id: true,
        durationMode: true,
        durationMinutes: true,
        durationMinMinutes: true,
        durationMaxMinutes: true,
        durationStepMinutes: true,
        bufferMinutes: true,
        peopleMax: true,
      },
    });
  }

  listActiveForBooking(
    locationId: string,
    db: Prisma.TransactionClient = this.db,
  ) {
    return db.service.findMany({
      where: {
        location: ACTIVE_LOCATION_WHERE,
        locationId,
        status: ServiceStatus.ACTIVE,
      },
      select: BOOKING_SERVICE_SELECT,
      orderBy: [{ sortOrder: 'asc' }, { title: 'asc' }],
    });
  }

  async resolveActiveForBooking(
    locationId: string,
    serviceIds: string[],
  ): Promise<ServiceWithImage[]> {
    const uniqueIds = [...new Set(serviceIds)];
    const services = await this.db.service.findMany({
      where: {
        location: ACTIVE_LOCATION_WHERE,
        id: { in: uniqueIds },
        locationId,
        status: ServiceStatus.ACTIVE,
      },
      include: { imageFile: true },
    });
    if (services.length !== uniqueIds.length) {
      throw new AppException(
        ErrorCode.BOOKING_SERVICE_NOT_FOUND,
        HttpStatus.NOT_FOUND,
      );
    }
    const byId = new Map(services.map((service) => [service.id, service]));
    return serviceIds.map((serviceId) => byId.get(serviceId)!);
  }

  async resolveCatalogEntries(
    locationId: string,
    ids: string[],
    tx: Prisma.TransactionClient,
  ): Promise<ServiceForCatalog[]> {
    if (ids.length === 0) return [];
    return tx.service.findMany({
      where: { location: ACTIVE_LOCATION_WHERE, locationId, id: { in: ids } },
      include: serviceCatalogInclude,
    });
  }

  /** Services of the location in any status, by title. Unknown ids are skipped. */
  findPriceEntries(
    locationId: string,
    ids: readonly string[],
  ): Promise<ServicePriceEntry[]> {
    if (ids.length === 0) return Promise.resolve([]);
    return this.db.service.findMany({
      where: {
        location: ACTIVE_LOCATION_WHERE,
        locationId,
        id: { in: [...ids] },
      },
      select: { id: true, title: true, price: true },
      orderBy: [{ title: 'asc' }, { id: 'asc' }],
    });
  }

  async assertIdsInLocation(locationId: string, ids: string[]): Promise<void> {
    if (ids.length === 0) return;
    const unique = [...new Set(ids)];
    const found = await this.db.service.findMany({
      where: {
        location: ACTIVE_LOCATION_WHERE,
        locationId,
        id: { in: unique },
      },
      select: { id: true },
    });
    if (found.length !== unique.length) {
      throw new AppException(
        ErrorCode.COMPENSATION_SERVICE_NOT_FOUND,
        HttpStatus.NOT_FOUND,
      );
    }
  }

  async findIdsByFilter(
    locationId: string,
    filter: ServiceFilter,
  ): Promise<string[]> {
    const rows = await this.db.service.findMany({
      where: this.buildFilterWhere(locationId, filter),
      select: { id: true },
    });
    return rows.map((r) => r.id);
  }

  private buildFilterWhere(
    locationId: string,
    filter: ServiceFilter,
  ): Prisma.ServiceWhereInput {
    const where: Prisma.ServiceWhereInput = {
      location: ACTIVE_LOCATION_WHERE,
      locationId,
    };
    const search = filter.search?.trim();
    if (search) {
      where.OR = [
        { title: { contains: search, mode: 'insensitive' } },
        { description: { contains: search, mode: 'insensitive' } },
        { category: { name: { contains: search, mode: 'insensitive' } } },
        {
          category: { description: { contains: search, mode: 'insensitive' } },
        },
      ];
    }
    if (filter.categoryId !== undefined) where.categoryId = filter.categoryId;
    if (filter.status !== undefined) where.status = filter.status;
    if (filter.performerKind) where.performerKind = filter.performerKind;
    return where;
  }

  async mediaCounts(locationId: string): Promise<ServiceMediaCounts> {
    const active = {
      location: ACTIVE_LOCATION_WHERE,
      locationId,
      status: ServiceStatus.ACTIVE,
    };
    const [activeCount, withMediaCount] = await Promise.all([
      this.db.service.count({ where: active }),
      this.db.service.count({
        where: {
          ...active,
          OR: [
            { imageFileId: { not: null } },
            { description: { not: null, notIn: [''] } },
          ],
        },
      }),
    ]);
    return { activeCount, withMediaCount };
  }

  /**
   * The locations among `locationIds` with a bookable service: an active service with an active
   * staff member.
   */
  async bookableLocationIds(
    locationIds: readonly string[],
  ): Promise<Set<string>> {
    if (locationIds.length === 0) return new Set();
    const rows = await this.db.service.groupBy({
      by: ['locationId'],
      where: {
        ...BOOKABLE_SERVICE_WHERE,
        locationId: { in: [...locationIds] },
      },
    });
    return new Set(rows.map((row) => row.locationId));
  }

  async bookableIds(ids: readonly string[]): Promise<Set<string>> {
    if (ids.length === 0) return new Set();
    const rows = await this.db.service.findMany({
      where: { ...OFFERED_ONLINE_WHERE, id: { in: [...new Set(ids)] } },
      select: { id: true },
    });
    return new Set(rows.map((row) => row.id));
  }
}
