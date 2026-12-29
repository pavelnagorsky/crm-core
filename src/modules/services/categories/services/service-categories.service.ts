import {
  HttpStatus,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { ServiceCategory } from '@prisma/client';
import { requireTransaction } from '../../../../shared/database/transactions/transaction-context.js';
import { DatabaseService } from '../../../../database/database.service.js';
import { AppCacheService } from '../../../../shared/cache/app-cache.service.js';
import { CacheDependency } from '../../../../shared/cache/cache-dependency.js';
import { ACTIVE_LOCATION_WHERE } from '../../../../shared/database/fragments/active-business.where.js';
import { PrismaErrorCode } from '../../../../shared/database/errors/prisma-error-codes.js';
import { AppException } from '../../../../shared/exceptions/app.exception.js';
import { ErrorCode } from '../../../../shared/validation/error-codes.enum.js';
import { AuditActionType } from '../../../audit/enums/audit-action-type.enum.js';
import { AuditEntity } from '../../../audit/enums/audit-entity.enum.js';
import { AuditEvent } from '../../../audit/enums/audit-event.enum.js';
import { SERVICE_CATEGORY_AUDIT_FIELDS } from '../../fields/service-category.fields.js';
import { AuditActor } from '../../../audit/interfaces/audit-actor.interface.js';
import { diffFields } from '../../../audit/utils/diff-fields.js';
import { DomainEventPublisher } from '../../../domain-events/services/domain-event-publisher.service.js';
import {
  ServiceCategoryCreated,
  ServiceCategoryDeleted,
  ServiceCategoryUpdated,
} from '../../events/service-category.events.js';
import { CreateServiceCategoryDto } from '../dto/create-service-category.dto.js';
import { UpdateServiceCategoryDto } from '../dto/update-service-category.dto.js';

@Injectable()
export class ServiceCategoriesService {
  createStarterCategories(
    locationId: string,
    names: readonly string[],
  ): Promise<ServiceCategory[]> {
    requireTransaction();
    return this.db.serviceCategory.createManyAndReturn({
      data: names.map((name, sortOrder) => ({ locationId, name, sortOrder })),
    });
  }

  /**
   * The categories of the location with these exact names, created when missing (sort order
   * after the last one). Returns every named category and the ones just created.
   */
  async resolveByNames(
    locationId: string,
    names: readonly string[],
  ): Promise<{
    categoryByName: Map<string, ServiceCategory>;
    created: ServiceCategory[];
  }> {
    requireTransaction();
    if (names.length === 0) return { categoryByName: new Map(), created: [] };
    const existing = await this.db.serviceCategory.findMany({
      where: { locationId, name: { in: [...names] } },
    });
    const categoryByName = new Map(existing.map((row) => [row.name, row]));
    const missing = names.filter((name) => !categoryByName.has(name));
    const last = await this.db.serviceCategory.aggregate({
      where: { locationId },
      _max: { sortOrder: true },
    });
    const first = (last._max.sortOrder ?? -1) + 1;
    const created = missing.length
      ? await this.db.serviceCategory.createManyAndReturn({
          data: missing.map((name, index) => ({
            locationId,
            name,
            sortOrder: first + index,
          })),
        })
      : [];
    for (const row of created) categoryByName.set(row.name, row);
    return { categoryByName, created };
  }

  private readonly logger = new Logger(ServiceCategoriesService.name);
  constructor(
    private readonly db: DatabaseService,
    private readonly cache: AppCacheService,
    private readonly publisher: DomainEventPublisher,
  ) {}

  async createCategory(
    locationId: string,
    dto: CreateServiceCategoryDto,
    actor: AuditActor,
  ): Promise<ServiceCategory> {
    try {
      const category = await this.db.$transaction(async () => {
        const created = await this.db.serviceCategory.create({
          data: {
            locationId,
            name: dto.name,
            description: dto.description?.trim() || null,
            sortOrder: dto.sortOrder ?? 0,
          },
        });
        await this.publisher.publish(ServiceCategoryCreated, {
          locationId,
          actor,
          subject: { type: AuditEntity.SERVICE, id: created.id },
          data: { categoryId: created.id },
          audit: {
            entityType: AuditEntity.SERVICE,
            entityId: created.id,
            eventType: AuditEvent.SERVICE_CATEGORY_CREATED,
            actionType: AuditActionType.CREATE,
            payload: {
              name: created.name,
              ...(created.description
                ? { description: created.description }
                : {}),
            },
          },
        });
        return created;
      });
      await this.cache.invalidate(CacheDependency.serviceCatalog(locationId));
      this.logger.log(
        `service category created: id=${category.id} locationId=${locationId}`,
      );
      return category;
    } catch (e: any) {
      if (e?.code === PrismaErrorCode.UNIQUE_CONSTRAINT_VIOLATION)
        throw new AppException(
          ErrorCode.CATEGORY_NAME_EXISTS,
          HttpStatus.CONFLICT,
        );
      throw e;
    }
  }

  async updateCategory(
    locationId: string,
    categoryId: string,
    dto: UpdateServiceCategoryDto,
    actor: AuditActor,
  ): Promise<ServiceCategory> {
    const existing = await this.db.serviceCategory.findFirst({
      where: { location: ACTIVE_LOCATION_WHERE, id: categoryId, locationId },
    });
    if (!existing) throw new NotFoundException('Service category not found');

    try {
      const { category, changes } = await this.db.$transaction(async () => {
        const updated = await this.db.serviceCategory.update({
          where: { id: categoryId },
          data: {
            name: dto.name,
            description: dto.description?.trim() || null,
            sortOrder: dto.sortOrder ?? existing.sortOrder,
          },
        });
        const diff = diffFields(
          existing,
          updated,
          SERVICE_CATEGORY_AUDIT_FIELDS,
        );
        if (diff.length > 0)
          await this.publisher.publish(ServiceCategoryUpdated, {
            locationId,
            actor,
            subject: { type: AuditEntity.SERVICE, id: categoryId },
            data: { categoryId },
            audit: {
              entityType: AuditEntity.SERVICE,
              entityId: categoryId,
              eventType: AuditEvent.SERVICE_CATEGORY_UPDATED,
              actionType: AuditActionType.MODIFY,
              payload: { changes: diff },
            },
          });
        return { category: updated, changes: diff };
      });
      await this.cache.invalidate(CacheDependency.serviceCatalog(locationId));
      if (changes.length > 0)
        this.logger.log(
          `service category updated: id=${categoryId} locationId=${locationId} fields=${changes.map((change) => change.field).join(',')}`,
        );
      return category;
    } catch (e: any) {
      if (e?.code === PrismaErrorCode.UNIQUE_CONSTRAINT_VIOLATION)
        throw new AppException(
          ErrorCode.CATEGORY_NAME_EXISTS,
          HttpStatus.CONFLICT,
        );
      throw e;
    }
  }

  async listCategories(locationId: string): Promise<ServiceCategory[]> {
    return this.db.serviceCategory.findMany({
      where: { location: ACTIVE_LOCATION_WHERE, locationId },
      orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
    });
  }

  listForBooking(locationId: string) {
    return this.db.serviceCategory.findMany({
      where: { locationId, location: ACTIVE_LOCATION_WHERE },
      select: { id: true, name: true, description: true, sortOrder: true },
      orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
    });
  }

  /** Names of the categories of the location by id; unknown ids are absent. */
  async findNames(
    locationId: string,
    ids: readonly string[],
  ): Promise<Map<string, string>> {
    if (ids.length === 0) return new Map();
    const categories = await this.db.serviceCategory.findMany({
      where: {
        location: ACTIVE_LOCATION_WHERE,
        locationId,
        id: { in: [...ids] },
      },
      select: { id: true, name: true },
    });
    return new Map(categories.map((category) => [category.id, category.name]));
  }

  async deleteCategory(
    locationId: string,
    categoryId: string,
    actor: AuditActor,
  ): Promise<void> {
    const category = await this.db.serviceCategory.findFirst({
      where: { location: ACTIVE_LOCATION_WHERE, id: categoryId, locationId },
    });
    if (!category) throw new NotFoundException('Service category not found');
    await this.db.$transaction(async () => {
      await this.db.serviceCategory.delete({ where: { id: categoryId } });
      await this.publisher.publish(ServiceCategoryDeleted, {
        locationId,
        actor,
        subject: { type: AuditEntity.SERVICE, id: categoryId },
        data: { categoryId },
        audit: {
          entityType: AuditEntity.SERVICE,
          entityId: categoryId,
          eventType: AuditEvent.SERVICE_CATEGORY_DELETED,
          actionType: AuditActionType.DELETE,
          payload: { name: category.name },
        },
      });
    });
    await this.cache.invalidate(CacheDependency.serviceCatalog(locationId));
    this.logger.log(
      `service category deleted: id=${categoryId} locationId=${locationId}`,
    );
  }
}
