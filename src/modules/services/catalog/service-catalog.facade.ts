import { HttpStatus, Injectable } from '@nestjs/common';
import { Prisma, ServiceStatus } from '@prisma/client';
import { AppCacheService } from '../../../shared/cache/app-cache.service.js';
import { ReadConsistency } from '../../../shared/cache/enums/read-consistency.enum.js';
import { AppException } from '../../../shared/exceptions/app.exception.js';
import { PaginatedResult } from '../../../shared/interfaces/paginated-result.interface.js';
import { ErrorCode } from '../../../shared/validation/error-codes.enum.js';
import { LocationService } from '../../location/services/location.service.js';
import { ServiceCategoriesService } from '../categories/services/service-categories.service.js';
import { SERVICE_CATALOG_CACHE } from './cache/service-catalog.cache.js';
import { ServiceCatalogCountsRequestDto } from './dto/service-catalog-counts-request.dto.js';
import { ServiceCatalogSearchRequestDto } from './dto/service-catalog-search-request.dto.js';
import { BookingCatalogSnapshot } from './interfaces/booking-catalog-snapshot.interface.js';
import { BookingServiceCatalog } from './interfaces/booking-service-catalog.interface.js';
import { ServiceBundleView } from './interfaces/service-bundle-view.interface.js';
import { ServiceCatalogCounts } from './interfaces/service-catalog-counts.interface.js';
import { ServiceCatalogItem } from './interfaces/service-catalog-item.js';
import { ServiceFilter } from './interfaces/service-filter.interface.js';
import { ServicePriceEntry } from './interfaces/service-price-entry.interface.js';
import { ServiceWithImage } from './interfaces/service-with-image.interface.js';
import { ServiceWithStaffCount } from './interfaces/service-with-staff-count.interface.js';
import { ServicePriceCatalog } from './interfaces/service-price-catalog.interface.js';
import { ServicePriceCatalogReadService } from './services/service-price-catalog-read.service.js';
import { ServiceBundleReadService } from './services/service-bundle-read.service.js';
import { ServiceCatalogReadService } from './services/service-catalog-read.service.js';
import { ServiceIntervalReadService } from './services/service-interval-read.service.js';
import { ServiceIntervalCategory } from './interfaces/service-interval-category.interface.js';
import { ServiceIntervalCoverage } from './interfaces/service-interval-coverage.interface.js';
import { ServiceTitle } from './interfaces/service-title.interface.js';
import { ServiceReadService } from './services/service-read.service.js';
import { ServiceMediaCounts } from './interfaces/service-media-counts.interface.js';
import { ServiceLineTiming } from './interfaces/service-line-timing.interface.js';

@Injectable()
export class ServiceCatalogFacade {
  constructor(
    private readonly services: ServiceReadService,
    private readonly bundles: ServiceBundleReadService,
    private readonly catalog: ServiceCatalogReadService,
    private readonly categories: ServiceCategoriesService,
    private readonly locations: LocationService,
    private readonly cache: AppCacheService,
    private readonly priceCatalog: ServicePriceCatalogReadService,
    private readonly intervals: ServiceIntervalReadService,
  ) {}

  async loadForBooking(locationId: string): Promise<BookingServiceCatalog> {
    const snapshot = await this.loadCatalogSnapshot(
      locationId,
      ReadConsistency.CACHED,
    );
    const services = snapshot.services.filter(
      (service) => service.status === ServiceStatus.ACTIVE,
    );
    const byId = new Map(
      snapshot.services.map((service) => [service.id, service]),
    );
    const bundles = snapshot.bundles.map((bundle) => ({
      ...bundle,
      items: bundle.items.map((item) => ({
        ...item,
        service: byId.get(item.serviceId)!,
      })),
    }));
    return {
      categories: snapshot.categories.map((category) => ({
        ...category,
        services: services.filter(
          (service) => service.categoryId === category.id,
        ),
        bundles: bundles.filter((bundle) => bundle.categoryId === category.id),
      })),
      services,
      bundles,
    };
  }

  /**
   * Bookable catalog of the location: active services and bundles, plus the services of
   * those bundles whatever their status. The same loader serves both consistencies.
   */
  async loadCatalogSnapshot(
    locationId: string,
    consistency: ReadConsistency,
    tx?: Prisma.TransactionClient,
  ): Promise<BookingCatalogSnapshot> {
    if (consistency === ReadConsistency.FRESH)
      return this.loadSnapshot(locationId, tx);
    const { brandId } = await this.locations.getBookingSettings(locationId);
    return this.cache.getOrLoad(
      SERVICE_CATALOG_CACHE,
      { brandId, locationId },
      () => this.loadSnapshot(locationId),
    );
  }

  private async loadSnapshot(
    locationId: string,
    tx?: Prisma.TransactionClient,
  ): Promise<BookingCatalogSnapshot> {
    const [categories, services, bundles] = await Promise.all([
      this.categories.listForBooking(locationId, tx),
      this.services.listActiveForBooking(locationId, tx),
      this.bundles.listActiveForBooking(locationId, tx),
    ]);
    const byId = new Map(services.map((service) => [service.id, service]));
    for (const bundle of bundles)
      for (const item of bundle.items) {
        if (!byId.has(item.serviceId)) byId.set(item.serviceId, item.service);
      }
    return {
      categories,
      services: [...byId.values()],
      bundles: bundles.map((bundle) => ({
        ...bundle,
        items: bundle.items.map(({ serviceId, sortOrder }) => ({
          serviceId,
          sortOrder,
        })),
      })),
    };
  }

  async resolveServicesForAvailability(
    locationId: string,
    serviceIds: string[],
  ) {
    const { services } = await this.loadForBooking(locationId);
    const byId = new Map(services.map((service) => [service.id, service]));
    if (serviceIds.some((id) => !byId.has(id)))
      throw new AppException(
        ErrorCode.BOOKING_SERVICE_NOT_FOUND,
        HttpStatus.NOT_FOUND,
      );
    return serviceIds.map((id) => byId.get(id)!);
  }

  async resolveBundleForAvailability(locationId: string, bundleId: string) {
    const { bundles } = await this.loadForBooking(locationId);
    const bundle = bundles.find((item) => item.id === bundleId);
    if (!bundle)
      throw new AppException(
        ErrorCode.BOOKING_BUNDLE_NOT_FOUND,
        HttpStatus.NOT_FOUND,
      );
    return bundle;
  }

  search(
    locationId: string,
    dto: ServiceCatalogSearchRequestDto,
  ): Promise<PaginatedResult<ServiceCatalogItem>> {
    return this.catalog.search(locationId, dto);
  }

  getCounts(
    locationId: string,
    dto: ServiceCatalogCountsRequestDto,
  ): Promise<ServiceCatalogCounts> {
    return this.catalog.counts(locationId, dto);
  }

  findServiceById(
    locationId: string,
    serviceId: string,
  ): Promise<ServiceWithStaffCount> {
    return this.services.findById(locationId, serviceId);
  }

  /** Length rules and buffers of the services of saved booking lines, in any status. */
  findLineTimings(
    locationId: string,
    serviceIds: readonly string[],
  ): Promise<ServiceLineTiming[]> {
    return this.services.findLineTimings(locationId, serviceIds);
  }

  findBundleById(
    locationId: string,
    bundleId: string,
  ): Promise<ServiceBundleView> {
    return this.bundles.findById(locationId, bundleId);
  }

  resolveServicesForBooking(
    locationId: string,
    serviceIds: string[],
  ): Promise<ServiceWithImage[]> {
    return this.services.resolveActiveForBooking(locationId, serviceIds);
  }

  resolveBundleForBooking(
    locationId: string,
    bundleId: string,
  ): Promise<ServiceBundleView> {
    return this.bundles.resolveActiveForBooking(locationId, bundleId);
  }

  findServicePriceEntries(
    locationId: string,
    serviceIds: readonly string[],
  ): Promise<ServicePriceEntry[]> {
    return this.services.findPriceEntries(locationId, serviceIds);
  }

  assertServiceIdsInLocation(
    locationId: string,
    serviceIds: string[],
  ): Promise<void> {
    return this.services.assertIdsInLocation(locationId, serviceIds);
  }

  findServiceIdsByFilter(
    locationId: string,
    filter: ServiceFilter,
  ): Promise<string[]> {
    return this.services.findIdsByFilter(locationId, filter);
  }

  findBundleTitles(bundleIds: readonly string[]): Promise<Map<string, string>> {
    return this.bundles.findTitles(bundleIds);
  }

  /** Names of the location's categories by id; unknown ids are absent. */
  findCategoryNames(
    locationId: string,
    categoryIds: readonly string[],
  ): Promise<Map<string, string>> {
    return this.categories.findNames(locationId, categoryIds);
  }

  /** Titles of the location's bundles in any status by id; unknown ids are absent. */
  findBundleTitlesInLocation(
    locationId: string,
    bundleIds: readonly string[],
  ): Promise<Map<string, string>> {
    return this.bundles.findTitlesInLocation(locationId, bundleIds);
  }

  /** Categories, services and bundles in any status with their prices: the price file lists them. */
  loadPriceCatalog(
    locationId: string,
    db?: Prisma.TransactionClient,
  ): Promise<ServicePriceCatalog> {
    return this.priceCatalog.load(locationId, db);
  }

  mediaCounts(locationId: string): Promise<ServiceMediaCounts> {
    return this.services.mediaCounts(locationId);
  }

  /** The locations among `locationIds` that have a service open for online booking. */
  bookableLocationIds(locationIds: readonly string[]): Promise<Set<string>> {
    return this.services.bookableLocationIds(locationIds);
  }

  /** The services among `ids` a guest can book online now, by the same rule. */
  bookableServiceIds(ids: readonly string[]): Promise<Set<string>> {
    return this.services.bookableIds(ids);
  }

  /** «Напомнить о повторе» of the location: categories and services in catalog order. */
  intervalCatalog(locationId: string): Promise<ServiceIntervalCategory[]> {
    return this.intervals.catalog(locationId);
  }

  /** Active services of the locations, and how many of them have «Напомнить о повторе». */
  intervalCoverage(
    locationIds: readonly string[],
  ): Promise<ServiceIntervalCoverage> {
    return this.intervals.coverage(locationIds);
  }

  /** The service a test mailing names: the first active one with an interval, else the first active one. */
  mailingSampleService(locationId: string): Promise<ServiceTitle | null> {
    return this.intervals.sample(locationId);
  }

  /** Services of the locations by id with their titles; ids outside them are absent. */
  serviceTitlesIn(
    locationIds: readonly string[],
    ids: readonly string[],
  ): Promise<ServiceTitle[]> {
    return this.intervals.titles(locationIds, ids);
  }
}
