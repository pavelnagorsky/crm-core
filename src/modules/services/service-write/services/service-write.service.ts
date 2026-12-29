import {
  HttpStatus,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import {
  LocationFeature,
  Prisma,
  Service,
  ServiceKind,
  ServiceStatus,
  StaffKind,
} from '@prisma/client';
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
import {
  SERVICE_AUDIT_FIELDS,
  toServiceAuditShape,
} from '../../fields/service.fields.js';
import { AuditActor } from '../../../audit/interfaces/audit-actor.interface.js';
import { diffFields } from '../../../audit/utils/diff-fields.js';
import { DomainEventPublisher } from '../../../domain-events/services/domain-event-publisher.service.js';
import { LocationService } from '../../../location/services/location.service.js';
import { StaffCreationService } from '../../../staff/services/staff-creation.service.js';
import {
  ServiceCreated,
  ServiceDeleted,
  ServiceStatusChanged,
  ServiceUpdated,
} from '../../events/service.events.js';
import { serviceHourlyPayload } from '../../rules/service-hourly-payload.rules.js';
import { isServiceDurationValid } from '../../rules/service-duration.rules.js';
import { isServiceGroupValid } from '../../rules/service-group.rules.js';
import {
  serviceGuestsError,
  serviceGuestsPayload,
} from '../../rules/service-guests.rules.js';
import { ServiceWithImage } from '../../catalog/interfaces/service-with-image.interface.js';
import { CreateServiceDto } from '../dto/create-service.dto.js';
import { UpdateServiceDto } from '../dto/update-service.dto.js';
import { ServiceRepeatIntervalInput } from '../interfaces/service-repeat-interval-input.interface.js';
import { StarterServiceInput } from '../interfaces/starter-service-input.interface.js';

const serviceAuditInclude = {
  imageFile: true,
  category: { select: { name: true } },
} satisfies Prisma.ServiceInclude;

function toNumberOrNull(
  value: string | Prisma.Decimal | null | undefined,
): number | null {
  return value === null || value === undefined ? null : Number(value);
}

@Injectable()
export class ServiceWriteService {
  createStarterServices(
    locationId: string,
    services: readonly StarterServiceInput[],
  ): Promise<Service[]> {
    requireTransaction();
    return this.db.service.createManyAndReturn({
      data: services.map((service) => ({
        ...service,
        locationId,
        status: ServiceStatus.INACTIVE,
      })),
    });
  }

  private readonly logger = new Logger(ServiceWriteService.name);
  constructor(
    private readonly db: DatabaseService,
    private readonly locationService: LocationService,
    private readonly cache: AppCacheService,
    private readonly publisher: DomainEventPublisher,
    private readonly staff: StaffCreationService,
  ) {}

  async create(
    locationId: string,
    dto: CreateServiceDto,
    actor: AuditActor,
  ): Promise<ServiceWithImage> {
    if (
      !isServiceDurationValid({
        durationMode: dto.durationMode,
        durationMinutes: dto.durationMinutes,
        durationMinMinutes: dto.durationMinMinutes ?? null,
        durationMaxMinutes: dto.durationMaxMinutes ?? null,
        durationStepMinutes: dto.durationStepMinutes ?? null,
      })
    )
      throw new AppException(
        ErrorCode.SERVICE_DURATION_RANGE_INVALID,
        HttpStatus.BAD_REQUEST,
      );
    const guestsError = serviceGuestsError({
      performerKind: dto.performerKind,
      peopleMax: dto.peopleMax ?? null,
      peopleIncluded: dto.peopleIncluded ?? null,
      extraPersonPrice: toNumberOrNull(dto.extraPersonPrice),
      maxPartySize: dto.maxPartySize ?? null,
    });
    if (guestsError)
      throw new AppException(guestsError, HttpStatus.BAD_REQUEST);
    const kind = dto.serviceKind ?? ServiceKind.INDIVIDUAL;
    const isGroup = kind === ServiceKind.GROUP;
    const group = {
      kind,
      groupSeats: dto.groupSeats ?? null,
      seatsPerBooking: dto.seatsPerBooking ?? (isGroup ? 1 : null),
    };
    if (
      !isServiceGroupValid({
        ...group,
        performerKind: dto.performerKind,
        durationMode: dto.durationMode,
        maxPartySize: dto.maxPartySize ?? null,
      })
    )
      throw new AppException(
        ErrorCode.SERVICE_GROUP_INVALID,
        HttpStatus.BAD_REQUEST,
      );
    if (isGroup)
      await this.locationService.assertFeature(
        locationId,
        LocationFeature.GROUPS,
      );
    const { currency } = await this.locationService.getLocale(locationId);
    const forResources = dto.performerKind === StaffKind.RESOURCE;
    const resources = forResources
      ? (await this.locationService.getTerms(locationId)).resource
      : null;
    const service = await this.db.$transaction(async () => {
      const created = await this.db.service.create({
        data: {
          locationId,
          ...group,
          performerKind: dto.performerKind,
          categoryId: dto.categoryId ?? null,
          imageFileId: dto.imageFileId ?? null,
          title: dto.title,
          description: dto.description ?? null,
          price: dto.price,
          durationMode: dto.durationMode,
          durationMinutes: dto.durationMinutes,
          durationMinMinutes: dto.durationMinMinutes ?? null,
          durationMaxMinutes: dto.durationMaxMinutes ?? null,
          durationStepMinutes: dto.durationStepMinutes ?? null,
          bufferMinutes: dto.bufferMinutes ?? 0,
          status: dto.status ?? ServiceStatus.ACTIVE,
          sortOrder: dto.sortOrder ?? 0,
          repeatIntervalDays: dto.repeatIntervalDays ?? null,
          maxPartySize: dto.maxPartySize ?? null,
          peopleMax: dto.peopleMax ?? null,
          peopleIncluded: dto.peopleIncluded ?? null,
          extraPersonPrice: dto.extraPersonPrice ?? null,
        },
        include: serviceAuditInclude,
      });
      await this.publisher.publish(ServiceCreated, {
        locationId,
        actor,
        subject: { type: AuditEntity.SERVICE, id: created.id },
        data: { serviceId: created.id },
        audit: {
          entityType: AuditEntity.SERVICE,
          entityId: created.id,
          eventType: AuditEvent.SERVICE_CREATED,
          actionType: AuditActionType.CREATE,
          payload: {
            title: created.title,
            price: created.price.toString(),
            durationMinutes: created.durationMinutes,
            ...serviceHourlyPayload(created),
            currency,
            ...(created.category?.name
              ? { categoryName: created.category.name }
              : {}),
            ...(created.imageFile?.fileName
              ? { imageName: created.imageFile.fileName }
              : {}),
            ...((created.maxPartySize ?? 1) > 1 && {
              maxPartySize: created.maxPartySize ?? 1,
            }),
            ...(created.groupSeats !== null && {
              groupSeats: created.groupSeats,
            }),
            ...serviceGuestsPayload(created),
            ...(resources && { performers: resources.plural }),
          },
        },
      });
      if (forResources)
        await this.staff.assignAllResources(locationId, created.id);
      return created;
    });
    await this.cache.invalidate(CacheDependency.serviceCatalog(locationId));
    if (forResources) {
      await this.cache.invalidate(CacheDependency.staffDirectory(locationId));
      await this.cache.invalidate(CacheDependency.pricing(locationId));
    }
    this.logger.log(
      `service created: id=${service.id} locationId=${locationId}`,
    );
    return service;
  }

  async update(
    locationId: string,
    serviceId: string,
    dto: UpdateServiceDto,
    actor: AuditActor,
  ): Promise<ServiceWithImage> {
    if (dto.performerKind !== undefined)
      throw new AppException(
        ErrorCode.SERVICE_PERFORMER_KIND_LOCKED,
        HttpStatus.BAD_REQUEST,
      );
    if (dto.durationMode !== undefined)
      throw new AppException(
        ErrorCode.SERVICE_DURATION_MODE_LOCKED,
        HttpStatus.BAD_REQUEST,
      );
    if (dto.serviceKind !== undefined)
      throw new AppException(
        ErrorCode.SERVICE_KIND_LOCKED,
        HttpStatus.BAD_REQUEST,
      );
    const old = await this.findInLocation(locationId, serviceId);
    if (
      !isServiceGroupValid({
        kind: old.kind,
        performerKind: old.performerKind,
        durationMode: old.durationMode,
        maxPartySize:
          dto.maxPartySize === undefined ? old.maxPartySize : dto.maxPartySize,
        groupSeats: dto.groupSeats ?? old.groupSeats,
        seatsPerBooking: dto.seatsPerBooking ?? old.seatsPerBooking,
      })
    )
      throw new AppException(
        ErrorCode.SERVICE_GROUP_INVALID,
        HttpStatus.BAD_REQUEST,
      );
    if (
      !isServiceDurationValid({
        durationMode: old.durationMode,
        durationMinutes: dto.durationMinutes ?? old.durationMinutes,
        durationMinMinutes: dto.durationMinMinutes ?? old.durationMinMinutes,
        durationMaxMinutes: dto.durationMaxMinutes ?? old.durationMaxMinutes,
        durationStepMinutes: dto.durationStepMinutes ?? old.durationStepMinutes,
      })
    )
      throw new AppException(
        ErrorCode.SERVICE_DURATION_RANGE_INVALID,
        HttpStatus.BAD_REQUEST,
      );
    const guestsError = serviceGuestsError({
      performerKind: old.performerKind,
      peopleMax: dto.peopleMax === undefined ? old.peopleMax : dto.peopleMax,
      peopleIncluded:
        dto.peopleIncluded === undefined
          ? old.peopleIncluded
          : dto.peopleIncluded,
      extraPersonPrice: toNumberOrNull(
        dto.extraPersonPrice === undefined
          ? old.extraPersonPrice
          : dto.extraPersonPrice,
      ),
      maxPartySize:
        dto.maxPartySize === undefined ? old.maxPartySize : dto.maxPartySize,
    });
    if (guestsError)
      throw new AppException(guestsError, HttpStatus.BAD_REQUEST);
    // The currency goes into the journal line of a money change only.
    const currency =
      dto.price === undefined && dto.extraPersonPrice === undefined
        ? undefined
        : (await this.locationService.getLocale(locationId)).currency;
    const { service, changes } = await this.db.$transaction(async () => {
      // In the transaction: a bundle that takes the service meanwhile is seen.
      if (
        (dto.peopleMax ?? 0) > 1 &&
        (await this.db.serviceBundleItem.count({ where: { serviceId } })) > 0
      )
        throw new AppException(
          ErrorCode.SERVICE_BUNDLE_GUESTS,
          HttpStatus.CONFLICT,
        );
      const updated = await this.db.service.update({
        where: { id: serviceId },
        data: {
          categoryId: dto.categoryId,
          imageFileId: dto.imageFileId,
          title: dto.title,
          description: dto.description,
          price: dto.price,
          durationMinutes: dto.durationMinutes,
          durationMinMinutes: dto.durationMinMinutes,
          durationMaxMinutes: dto.durationMaxMinutes,
          durationStepMinutes: dto.durationStepMinutes,
          bufferMinutes: dto.bufferMinutes,
          sortOrder: dto.sortOrder,
          repeatIntervalDays: dto.repeatIntervalDays,
          maxPartySize: dto.maxPartySize,
          groupSeats: dto.groupSeats,
          seatsPerBooking: dto.seatsPerBooking,
          peopleMax: dto.peopleMax,
          peopleIncluded: dto.peopleIncluded,
          extraPersonPrice: dto.extraPersonPrice,
        },
        include: serviceAuditInclude,
      });
      const diff = diffFields(
        toServiceAuditShape(old),
        toServiceAuditShape(updated),
        SERVICE_AUDIT_FIELDS,
      );
      if (diff.length > 0) {
        const moneyChanged = diff.some(
          (change) =>
            change.field === 'price' || change.field === 'extraPersonPrice',
        );
        await this.publisher.publish(ServiceUpdated, {
          locationId,
          actor,
          subject: { type: AuditEntity.SERVICE, id: serviceId },
          data: { serviceId },
          audit: {
            entityType: AuditEntity.SERVICE,
            entityId: serviceId,
            eventType: AuditEvent.SERVICE_UPDATED,
            actionType: AuditActionType.MODIFY,
            payload: {
              changes: diff,
              ...(moneyChanged && currency ? { currency } : {}),
            },
          },
        });
      }
      return { service: updated, changes: diff };
    });
    await this.cache.invalidate(CacheDependency.serviceCatalog(locationId));
    if (changes.length > 0)
      this.logger.log(
        `service updated: id=${serviceId} locationId=${locationId} fields=${changes.map((change) => change.field).join(',')}`,
      );
    return service;
  }

  /**
   * «Напомнить о повторе» of many services of the location at once (docs/mailings-api.md,
   * section 3.5): one transaction, one `service.updated` with its audit per changed service.
   * 404 when a service is not of the location.
   */
  async updateRepeatIntervals(
    locationId: string,
    items: readonly ServiceRepeatIntervalInput[],
    actor: AuditActor,
  ): Promise<void> {
    const wanted = new Map(
      items.map((item) => [item.serviceId, item.repeatIntervalDays]),
    );
    const changed = await this.db.$transaction(async () => {
      const services = await this.db.service.findMany({
        where: {
          location: ACTIVE_LOCATION_WHERE,
          locationId,
          id: { in: [...wanted.keys()] },
        },
        include: serviceAuditInclude,
        orderBy: { id: 'asc' },
      });
      if (services.length !== wanted.size)
        throw new NotFoundException('Service not found');
      const ids: string[] = [];
      for (const old of services) {
        const repeatIntervalDays = wanted.get(old.id) ?? null;
        if (old.repeatIntervalDays === repeatIntervalDays) continue;
        const updated = await this.db.service.update({
          where: { id: old.id },
          data: { repeatIntervalDays },
          include: serviceAuditInclude,
        });
        await this.publisher.publish(ServiceUpdated, {
          locationId,
          actor,
          subject: { type: AuditEntity.SERVICE, id: old.id },
          data: { serviceId: old.id },
          audit: {
            entityType: AuditEntity.SERVICE,
            entityId: old.id,
            eventType: AuditEvent.SERVICE_UPDATED,
            actionType: AuditActionType.MODIFY,
            payload: {
              changes: diffFields(
                toServiceAuditShape(old),
                toServiceAuditShape(updated),
                SERVICE_AUDIT_FIELDS,
              ),
            },
          },
        });
        ids.push(old.id);
      }
      return ids;
    });
    if (!changed.length) return;
    await this.cache.invalidate(CacheDependency.serviceCatalog(locationId));
    this.logger.log(
      `service repeat intervals updated: locationId=${locationId} services=${changed.length}`,
    );
  }

  private async findInLocation(locationId: string, serviceId: string) {
    const service = await this.db.service.findFirst({
      where: { location: ACTIVE_LOCATION_WHERE, id: serviceId, locationId },
      include: serviceAuditInclude,
    });
    if (!service) throw new NotFoundException('Service not found');
    return service;
  }

  async changeStatus(
    locationId: string,
    serviceId: string,
    status: ServiceStatus,
    actor: AuditActor,
  ): Promise<void> {
    const service = await this.findInLocation(locationId, serviceId);
    if (service.status === status) {
      throw new AppException(
        ErrorCode.SERVICE_STATUS_ALREADY_SET,
        HttpStatus.CONFLICT,
      );
    }
    await this.db.$transaction(async () => {
      await this.db.service.update({
        where: { id: serviceId },
        data: { status },
      });
      await this.publisher.publish(ServiceStatusChanged, {
        locationId,
        actor,
        subject: { type: AuditEntity.SERVICE, id: serviceId },
        data: { serviceId, status },
        audit: {
          entityType: AuditEntity.SERVICE,
          entityId: serviceId,
          eventType: AuditEvent.SERVICE_UPDATED,
          actionType: AuditActionType.MODIFY,
          payload: {
            changes: [{ field: 'status', from: service.status, to: status }],
          },
        },
      });
    });
    await this.cache.invalidate(CacheDependency.serviceCatalog(locationId));
    this.logger.log(
      `service status: id=${serviceId} locationId=${locationId} status=${status}`,
    );
  }

  async delete(
    locationId: string,
    serviceId: string,
    actor: AuditActor,
  ): Promise<void> {
    const service = await this.findInLocation(locationId, serviceId);
    try {
      await this.db.$transaction(async () => {
        await this.db.service.delete({ where: { id: serviceId } });
        await this.publisher.publish(ServiceDeleted, {
          locationId,
          actor,
          subject: { type: AuditEntity.SERVICE, id: serviceId },
          data: { serviceId },
          audit: {
            entityType: AuditEntity.SERVICE,
            entityId: serviceId,
            eventType: AuditEvent.SERVICE_DELETED,
            actionType: AuditActionType.DELETE,
            payload: { title: service.title },
          },
        });
      });
      await this.cache.invalidate(CacheDependency.serviceCatalog(locationId));
      await this.cache.invalidate(CacheDependency.staffDirectory(locationId));
    } catch (e: any) {
      if (e?.code === PrismaErrorCode.FOREIGN_KEY_VIOLATION) {
        throw new AppException(ErrorCode.SERVICE_IN_USE, HttpStatus.CONFLICT);
      }
      throw e;
    }
    this.logger.log(
      `service deleted: id=${serviceId} locationId=${locationId}`,
    );
  }
}
