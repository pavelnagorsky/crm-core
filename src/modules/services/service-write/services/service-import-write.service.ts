import { Injectable, Logger } from '@nestjs/common';
import { ServiceStatus, StaffKind } from '@prisma/client';
import { randomUUID } from 'crypto';
import { DatabaseService } from '../../../../database/database.service.js';
import { requireTransaction } from '../../../../shared/database/transactions/transaction-context.js';
import { AppCacheService } from '../../../../shared/cache/app-cache.service.js';
import { CacheDependency } from '../../../../shared/cache/cache-dependency.js';
import { AuditActionType } from '../../../audit/enums/audit-action-type.enum.js';
import { AuditEntity } from '../../../audit/enums/audit-entity.enum.js';
import { AuditEvent } from '../../../audit/enums/audit-event.enum.js';
import { AuditActor } from '../../../audit/interfaces/audit-actor.interface.js';
import { DomainEventPublisher } from '../../../domain-events/services/domain-event-publisher.service.js';
import { LocationService } from '../../../location/services/location.service.js';
import { ServiceCategoryCreated } from '../../events/service-category.events.js';
import { ServiceCreated } from '../../events/service.events.js';
import { ServiceCategoriesService } from '../../categories/services/service-categories.service.js';
import { serviceHourlyPayload } from '../../rules/service-hourly-payload.rules.js';
import { ImportedCatalogCreation } from '../interfaces/imported-catalog-creation.interface.js';
import { ImportedServiceInput } from '../interfaces/imported-service-input.interface.js';

/** Creates services and categories from a price file inside the transaction of the caller. */
@Injectable()
export class ServiceImportWriteService {
  private readonly logger = new Logger(ServiceImportWriteService.name);

  constructor(
    private readonly categories: ServiceCategoriesService,
    private readonly locationService: LocationService,
    private readonly publisher: DomainEventPublisher,
    private readonly cache: AppCacheService,
    private readonly db: DatabaseService,
  ) {}

  /**
   * Creates the missing categories (by exact name) and the services: ACTIVE, no buffer, sort
   * order after the last of the category. No staff are assigned.
   */
  async create(
    locationId: string,
    inputs: readonly ImportedServiceInput[],
  ): Promise<ImportedCatalogCreation> {
    requireTransaction();
    const names = [
      ...new Set(inputs.flatMap((input) => input.categoryName ?? [])),
    ];
    const { categoryByName, created } = await this.categories.resolveByNames(
      locationId,
      names,
    );

    const lastOrders = await this.db.service.groupBy({
      by: ['categoryId'],
      where: { locationId },
      _max: { sortOrder: true },
    });
    const nextOrder = new Map(
      lastOrders.map((row) => [row.categoryId, (row._max.sortOrder ?? -1) + 1]),
    );
    const rows = inputs.map((input) => {
      const categoryId = input.categoryName
        ? (categoryByName.get(input.categoryName)?.id ?? null)
        : null;
      const sortOrder = nextOrder.get(categoryId) ?? 0;
      nextOrder.set(categoryId, sortOrder + 1);
      return {
        id: randomUUID(),
        locationId,
        categoryId,
        title: input.title,
        description: input.description,
        price: input.price,
        durationMode: input.durationMode,
        durationMinutes: input.durationMinutes,
        durationMinMinutes: input.durationMinMinutes,
        durationMaxMinutes: input.durationMaxMinutes,
        durationStepMinutes: input.durationStepMinutes,
        bufferMinutes: 0,
        status: ServiceStatus.ACTIVE,
        performerKind: StaffKind.PERSON,
        sortOrder,
      };
    });
    const services = rows.length
      ? await this.db.service.createManyAndReturn({ data: rows })
      : [];
    const byId = new Map(services.map((service) => [service.id, service]));
    return {
      categories: created,
      services: rows.map((row, index) => ({
        service: byId.get(row.id)!,
        categoryName: inputs[index].categoryName,
      })),
    };
  }

  /** Publishes the created categories and services in the transaction that wrote them. */
  async publishCreated(
    locationId: string,
    creation: ImportedCatalogCreation,
    actor: AuditActor,
  ): Promise<void> {
    if (creation.categories.length === 0 && creation.services.length === 0)
      return;
    const { currency } = await this.locationService.getLocale(locationId);
    const occurredAt = new Date();
    for (const category of creation.categories) {
      await this.publisher.publish(ServiceCategoryCreated, {
        locationId,
        actor,
        occurredAt,
        subject: { type: AuditEntity.SERVICE, id: category.id },
        data: { categoryId: category.id },
        audit: {
          entityType: AuditEntity.SERVICE,
          entityId: category.id,
          eventType: AuditEvent.SERVICE_CATEGORY_CREATED,
          actionType: AuditActionType.CREATE,
          payload: { name: category.name },
        },
      });
    }
    for (const { service, categoryName } of creation.services) {
      await this.publisher.publish(ServiceCreated, {
        locationId,
        actor,
        occurredAt,
        subject: { type: AuditEntity.SERVICE, id: service.id },
        data: { serviceId: service.id },
        audit: {
          entityType: AuditEntity.SERVICE,
          entityId: service.id,
          eventType: AuditEvent.SERVICE_CREATED,
          actionType: AuditActionType.CREATE,
          payload: {
            title: service.title,
            price: service.price.toString(),
            durationMinutes: service.durationMinutes,
            ...serviceHourlyPayload(service),
            currency,
            ...(categoryName ? { categoryName } : {}),
          },
        },
      });
    }
  }

  /** Cache reset; call after the transaction has committed. */
  async afterCommit(
    locationId: string,
    creation: ImportedCatalogCreation,
  ): Promise<void> {
    if (creation.categories.length === 0 && creation.services.length === 0)
      return;
    await this.cache.invalidate(CacheDependency.serviceCatalog(locationId));
    for (const { service } of creation.services)
      this.logger.log(
        `service created from import: id=${service.id} locationId=${locationId}`,
      );
  }
}
