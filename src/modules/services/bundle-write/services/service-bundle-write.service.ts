import {
  HttpStatus,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { DurationMode, ServiceKind, ServiceStatus } from '@prisma/client';
import { DatabaseService } from '../../../../database/database.service.js';
import { AppCacheService } from '../../../../shared/cache/app-cache.service.js';
import { CacheDependency } from '../../../../shared/cache/cache-dependency.js';
import { ACTIVE_LOCATION_WHERE } from '../../../../shared/database/fragments/active-business.where.js';
import { PrismaErrorCode } from '../../../../shared/database/errors/prisma-error-codes.js';
import { AppException } from '../../../../shared/exceptions/app.exception.js';
import { MoneyUtils } from '../../../../shared/money/money.utils.js';
import { ErrorCode } from '../../../../shared/validation/error-codes.enum.js';
import { AuditActionType } from '../../../audit/enums/audit-action-type.enum.js';
import { AuditEntity } from '../../../audit/enums/audit-entity.enum.js';
import { AuditEvent } from '../../../audit/enums/audit-event.enum.js';
import {
  SERVICE_BUNDLE_AUDIT_FIELDS,
  toServiceBundleAuditShape,
} from '../../fields/service-bundle.fields.js';
import { AuditActor } from '../../../audit/interfaces/audit-actor.interface.js';
import { diffFields } from '../../../audit/utils/diff-fields.js';
import { DomainEventPublisher } from '../../../domain-events/services/domain-event-publisher.service.js';
import { LocationService } from '../../../location/services/location.service.js';
import { ServiceBundleView } from '../../catalog/interfaces/service-bundle-view.interface.js';
import { ServiceCatalogFacade } from '../../catalog/service-catalog.facade.js';
import { MULTI_SERVICE_MAX_ITEMS } from '../../constants/multi-service.constants.js';
import { BundlePricingMode } from '../../enums/bundle-pricing-mode.enum.js';
import {
  ServiceBundleCreated,
  ServiceBundleDeleted,
  ServiceBundleStatusChanged,
  ServiceBundleUpdated,
} from '../../events/service-bundle.events.js';
import { CreateServiceBundleDto } from '../dto/create-service-bundle.dto.js';
import { UpdateServiceBundleDto } from '../dto/update-service-bundle.dto.js';

const serviceBundleInclude = {
  imageFile: true,
  category: { select: { name: true } },
  items: { orderBy: { sortOrder: 'asc' as const }, include: { service: true } },
};

@Injectable()
export class ServiceBundleWriteService {
  private readonly logger = new Logger(ServiceBundleWriteService.name);
  constructor(
    private readonly db: DatabaseService,
    private readonly locationService: LocationService,
    private readonly catalog: ServiceCatalogFacade,
    private readonly cache: AppCacheService,
    private readonly publisher: DomainEventPublisher,
  ) {}

  async create(
    locationId: string,
    dto: CreateServiceBundleDto,
    actor: AuditActor,
  ): Promise<ServiceBundleView> {
    await this.assertBundleValid(locationId, dto);
    const currency =
      dto.fixedPrice == null
        ? undefined
        : (await this.locationService.getLocale(locationId)).currency;
    const bundle = await this.db.$transaction(async (tx) => {
      const created = await tx.serviceBundle.create({
        data: {
          locationId,
          categoryId: dto.categoryId ?? null,
          imageFileId: dto.imageFileId ?? null,
          title: dto.title,
          description: dto.description ?? null,
          executionMode: dto.executionMode ?? 'SEQUENTIAL',
          pricingMode: dto.pricingMode ?? BundlePricingMode.SUM,
          fixedPrice: dto.fixedPrice ?? null,
          status: dto.status ?? ServiceStatus.ACTIVE,
          sortOrder: dto.sortOrder ?? 0,
          people: dto.people ?? null,
          items: {
            create: dto.items.map((item, index) => ({
              serviceId: item.serviceId,
              sortOrder: item.sortOrder ?? index,
            })),
          },
        },
        include: serviceBundleInclude,
      });
      await this.publisher.publish(tx, ServiceBundleCreated, {
        locationId,
        actor,
        subject: { type: AuditEntity.SERVICE, id: created.id },
        data: { bundleId: created.id },
        audit: {
          entityType: AuditEntity.SERVICE,
          entityId: created.id,
          eventType: AuditEvent.SERVICE_BUNDLE_CREATED,
          actionType: AuditActionType.CREATE,
          payload: {
            title: created.title,
            pricingMode: created.pricingMode,
            executionMode: created.executionMode,
            itemTitles: created.items
              .map((item) => item.service.title)
              .join(', '),
            ...(created.fixedPrice == null
              ? {}
              : {
                  fixedPrice: MoneyUtils.format(created.fixedPrice),
                  currency,
                }),
            ...((created.people ?? 1) > 1 && { people: created.people ?? 1 }),
          },
        },
      });
      return created;
    });
    await this.cache.invalidate(CacheDependency.serviceCatalog(locationId));
    this.logger.log(
      `service bundle created: id=${bundle.id} locationId=${locationId} items=${bundle.items.length}`,
    );
    return bundle;
  }

  async update(
    locationId: string,
    bundleId: string,
    dto: UpdateServiceBundleDto,
    actor: AuditActor,
  ): Promise<ServiceBundleView> {
    const old = await this.findInLocation(locationId, bundleId);
    if (dto.items)
      await this.assertBundleValid(locationId, {
        ...old,
        ...dto,
        items: dto.items,
      } as CreateServiceBundleDto);
    else
      await this.assertPricingValid(
        dto.pricingMode ?? old.pricingMode,
        dto.fixedPrice !== undefined
          ? dto.fixedPrice
          : (old.fixedPrice?.toString() ?? null),
      );

    // The currency goes into the journal line of a fixed price change only.
    const currency =
      dto.fixedPrice === undefined
        ? undefined
        : (await this.locationService.getLocale(locationId)).currency;
    const { bundle, changes } = await this.db.$transaction(async (tx) => {
      const updated = await tx.serviceBundle.update({
        where: { id: bundleId },
        data: {
          categoryId: dto.categoryId,
          imageFileId: dto.imageFileId,
          title: dto.title,
          description: dto.description,
          executionMode: dto.executionMode,
          pricingMode: dto.pricingMode,
          fixedPrice: dto.fixedPrice !== undefined ? dto.fixedPrice : undefined,
          status: dto.status,
          sortOrder: dto.sortOrder,
          people: dto.people,
          ...(dto.items
            ? {
                items: {
                  deleteMany: {},
                  create: dto.items.map((item, index) => ({
                    serviceId: item.serviceId,
                    sortOrder: item.sortOrder ?? index,
                  })),
                },
              }
            : {}),
        },
        include: serviceBundleInclude,
      });
      const diff = diffFields(
        toServiceBundleAuditShape(old),
        toServiceBundleAuditShape(updated),
        SERVICE_BUNDLE_AUDIT_FIELDS,
      );
      if (diff.length > 0) {
        const priceChanged = diff.some(
          (change) => change.field === 'fixedPrice',
        );
        await this.publisher.publish(tx, ServiceBundleUpdated, {
          locationId,
          actor,
          subject: { type: AuditEntity.SERVICE, id: bundleId },
          data: { bundleId },
          audit: {
            entityType: AuditEntity.SERVICE,
            entityId: bundleId,
            eventType: AuditEvent.SERVICE_BUNDLE_UPDATED,
            actionType: AuditActionType.MODIFY,
            payload: {
              changes: diff,
              ...(priceChanged && currency ? { currency } : {}),
            },
          },
        });
      }
      return { bundle: updated, changes: diff };
    });
    await this.cache.invalidate(CacheDependency.serviceCatalog(locationId));
    if (changes.length > 0)
      this.logger.log(
        `service bundle updated: id=${bundleId} locationId=${locationId} fields=${changes.map((change) => change.field).join(',')}`,
      );
    return bundle;
  }

  async changeStatus(
    locationId: string,
    bundleId: string,
    status: ServiceStatus,
    actor: AuditActor,
  ): Promise<void> {
    const bundle = await this.findInLocation(locationId, bundleId);
    if (bundle.status === status)
      throw new AppException(
        ErrorCode.SERVICE_STATUS_ALREADY_SET,
        HttpStatus.CONFLICT,
      );
    await this.db.$transaction(async (tx) => {
      await tx.serviceBundle.update({
        where: { id: bundleId },
        data: { status },
      });
      await this.publisher.publish(tx, ServiceBundleStatusChanged, {
        locationId,
        actor,
        subject: { type: AuditEntity.SERVICE, id: bundleId },
        data: { bundleId, status },
        audit: {
          entityType: AuditEntity.SERVICE,
          entityId: bundleId,
          eventType: AuditEvent.SERVICE_BUNDLE_UPDATED,
          actionType: AuditActionType.MODIFY,
          payload: {
            changes: [{ field: 'status', from: bundle.status, to: status }],
          },
        },
      });
    });
    await this.cache.invalidate(CacheDependency.serviceCatalog(locationId));
    this.logger.log(
      `service bundle status: id=${bundleId} locationId=${locationId} status=${status}`,
    );
  }

  async delete(
    locationId: string,
    bundleId: string,
    actor: AuditActor,
  ): Promise<void> {
    const bundle = await this.findInLocation(locationId, bundleId);
    try {
      await this.db.$transaction(async (tx) => {
        await tx.serviceBundle.delete({ where: { id: bundleId } });
        await this.publisher.publish(tx, ServiceBundleDeleted, {
          locationId,
          actor,
          subject: { type: AuditEntity.SERVICE, id: bundleId },
          data: { bundleId },
          audit: {
            entityType: AuditEntity.SERVICE,
            entityId: bundleId,
            eventType: AuditEvent.SERVICE_BUNDLE_DELETED,
            actionType: AuditActionType.DELETE,
            payload: { title: bundle.title },
          },
        });
      });
      await this.cache.invalidate(CacheDependency.serviceCatalog(locationId));
    } catch (e: any) {
      if (e?.code === PrismaErrorCode.FOREIGN_KEY_VIOLATION) {
        throw new AppException(ErrorCode.SERVICE_IN_USE, HttpStatus.CONFLICT);
      }
      throw e;
    }
    this.logger.log(
      `service bundle deleted: id=${bundleId} locationId=${locationId}`,
    );
  }

  private async findInLocation(
    locationId: string,
    bundleId: string,
  ): Promise<ServiceBundleView> {
    const bundle = await this.db.serviceBundle.findFirst({
      where: { location: ACTIVE_LOCATION_WHERE, id: bundleId, locationId },
      include: serviceBundleInclude,
    });
    if (!bundle) throw new NotFoundException('Service bundle not found');
    return bundle;
  }

  private async assertBundleValid(
    locationId: string,
    dto: CreateServiceBundleDto,
  ): Promise<void> {
    if (dto.items.length < 2 || dto.items.length > MULTI_SERVICE_MAX_ITEMS) {
      throw new AppException(
        ErrorCode.BUNDLE_ITEMS_INVALID,
        HttpStatus.BAD_REQUEST,
      );
    }
    await this.assertPricingValid(
      dto.pricingMode ?? BundlePricingMode.SUM,
      dto.fixedPrice ?? null,
    );
    const uniqueServiceIds = [
      ...new Set(dto.items.map((item) => item.serviceId)),
    ];
    const services = await this.catalog.resolveServicesForBooking(
      locationId,
      uniqueServiceIds,
    );
    // A group service is booked by its classes, not by a free time.
    if (services.some((service) => service.kind === ServiceKind.GROUP))
      throw new AppException(
        ErrorCode.SERVICE_BUNDLE_GROUP_SERVICE,
        HttpStatus.CONFLICT,
      );
    // The length of an hourly service is chosen per visit, a bundle has no fixed length.
    if (services.some((service) => service.durationMode === DurationMode.RANGE))
      throw new AppException(
        ErrorCode.SERVICE_BUNDLE_HOURLY,
        HttpStatus.CONFLICT,
      );
    // The engine ignores guests on bundle lines.
    if (services.some((service) => (service.peopleMax ?? 1) > 1))
      throw new AppException(
        ErrorCode.SERVICE_BUNDLE_GUESTS,
        HttpStatus.CONFLICT,
      );
  }

  private async assertPricingValid(
    pricingMode: string,
    fixedPrice: string | null,
  ): Promise<void> {
    if (pricingMode === BundlePricingMode.FIXED && !fixedPrice) {
      throw new AppException(
        ErrorCode.BUNDLE_FIXED_PRICE_REQUIRED,
        HttpStatus.BAD_REQUEST,
      );
    }
    if (pricingMode === BundlePricingMode.SUM && fixedPrice) {
      throw new AppException(
        ErrorCode.BUNDLE_PRICE_MODE_INVALID,
        HttpStatus.BAD_REQUEST,
      );
    }
  }
}
