import { HttpStatus, Injectable } from '@nestjs/common';
import { Prisma, ServiceStatus, StaffKind, StaffStatus } from '@prisma/client';
import { DatabaseService } from '../../../database/database.service.js';
import { AppCacheService } from '../../../shared/cache/app-cache.service.js';
import { CacheDependency } from '../../../shared/cache/cache-dependency.js';
import { ACTIVE_LOCATION_WHERE } from '../../../shared/database/active-business.where.js';
import { AppException } from '../../../shared/exceptions/app.exception.js';
import { ErrorCode } from '../../../shared/validation/error-codes.enum.js';
import { AuditActionType } from '../../audit/enums/audit-action-type.enum.js';
import { AuditEntity } from '../../audit/enums/audit-entity.enum.js';
import { AuditEvent } from '../../audit/enums/audit-event.enum.js';
import { AuditActor } from '../../audit/interfaces/audit-actor.interface.js';
import { DomainEventPublisher } from '../../domain-events/services/domain-event-publisher.service.js';
import { LocationService } from '../../location/services/location.service.js';
import { ServiceCatalogFacade } from '../../services/catalog/service-catalog.facade.js';
import { CreateStaffDto } from '../dto/create-staff.dto.js';
import { StaffScope } from '../enums/staff-scope.enum.js';
import { StaffCreated } from '../events/staff.events.js';
import { StaffWithAvatar } from '../interfaces/staff-with-avatar.interface.js';
import { mapPerformerKindMismatch } from '../rules/performer-kind-mismatch.rules.js';
import {
  numberedResourceNames,
  splitNumberedName,
} from '../rules/resource-names.rules.js';
import { assertKindFields } from '../rules/staff-kind.rules.js';
import { staffScopeWhere } from '../rules/staff-scope.rules.js';
import { resolvePriceLevelId } from '../utils/price-level-id.js';
import { normalizeStaffDescription } from '../utils/staff-description.js';
import { StaffSeatsService } from './staff-seats.service.js';

/**
 * New staff cards (docs/resources-rental-tech.md, 3.1): a person, or resources numbered after those before them, with
 * the services of the resources before them; the services of resources given to every resource. Owns the plan seat
 * check of a new card.
 */
@Injectable()
export class StaffCreationService {
  constructor(
    private readonly db: DatabaseService,
    private readonly publisher: DomainEventPublisher,
    private readonly locationService: LocationService,
    private readonly cache: AppCacheService,
    private readonly catalog: ServiceCatalogFacade,
    private readonly seats: StaffSeatsService,
  ) {}

  /**
   * One person, or one or more resources at once (`count`, numbered names). A card that gets services takes a plan
   * seat. A resource without `serviceIds` gets the services of the resources before it (`defaultResourceServiceIds`).
   */
  async create(
    locationId: string,
    dto: CreateStaffDto,
    actor: AuditActor,
  ): Promise<StaffWithAvatar[]> {
    assertKindFields(dto.kind, dto);
    if (dto.kind === StaffKind.PERSON && (dto.count ?? 1) > 1)
      throw new AppException(
        ErrorCode.STAFF_RESOURCE_FIELDS,
        HttpStatus.BAD_REQUEST,
      );
    const location = await this.locationService.findById(locationId);
    // The word of the location for a resource, kept in the audit: «Пул 3, стол».
    const resourceTerm =
      dto.kind === StaffKind.RESOURCE
        ? (await this.locationService.getTerms(locationId)).resource.nom
        : null;
    const serviceIds = [
      ...new Set(
        dto.serviceIds ??
          (dto.kind === StaffKind.RESOURCE
            ? await this.defaultResourceServiceIds(locationId, dto.name)
            : []),
      ),
    ];
    const created = await this.db.$transaction(async (tx) => {
      const names =
        dto.kind === StaffKind.RESOURCE
          ? numberedResourceNames(
              dto.name,
              dto.count ?? 1,
              await this.resourceNames(locationId, tx),
            )
          : [dto.name];
      if (serviceIds.length)
        await this.seats.assertAvailable(location.brandId, tx, names.length);
      const priceLevelId = await resolvePriceLevelId(
        locationId,
        dto.priceLevelId,
        tx,
      );
      const members: StaffWithAvatar[] = [];
      for (const name of names) {
        const member = await this.insertMember(tx, locationId, {
          ...dto,
          name,
          priceLevelId,
          serviceIds,
        });
        await this.publisher.publish(tx, StaffCreated, {
          locationId,
          actor,
          subject: { type: AuditEntity.STAFF, id: member.id },
          data: { staffId: member.id },
          audit: {
            entityType: AuditEntity.STAFF,
            entityId: member.id,
            eventType: AuditEvent.STAFF_CREATED,
            actionType: AuditActionType.CREATE,
            payload: {
              name: member.name,
              roleTitle: member.roleTitle,
              kind: member.kind,
              ...(resourceTerm && { resourceTerm }),
            },
          },
        });
        members.push(member);
      }
      return members;
    });
    await this.cache.invalidate(CacheDependency.staffDirectory(locationId));
    if (created[0]?.priceLevelId || serviceIds.length)
      await this.cache.invalidate(CacheDependency.pricing(locationId));
    return created;
  }

  /**
   * A new service of resources created without performers goes to every active resource of the location, in the
   * transaction that creates it. Resources that had no service take plan seats.
   */
  async assignAllResources(
    locationId: string,
    serviceId: string,
    tx: Prisma.TransactionClient,
  ): Promise<number> {
    const resources = await tx.staff.findMany({
      where: {
        location: ACTIVE_LOCATION_WHERE,
        locationId,
        status: StaffStatus.ACTIVE,
        ...staffScopeWhere(StaffScope.RESOURCES),
      },
      select: { id: true, _count: { select: { staffServices: true } } },
    });
    if (!resources.length) return 0;
    const { brandId } = await this.locationService.findById(locationId, tx);
    await this.seats.assertAvailable(
      brandId,
      tx,
      resources.filter((resource) => resource._count.staffServices === 0)
        .length,
    );
    const result = await tx.staffService.createMany({
      data: resources.map((resource) => ({
        staffId: resource.id,
        serviceId,
        kind: StaffKind.RESOURCE,
      })),
      skipDuplicates: true,
    });
    return result.count;
  }

  /** The row of a new card; a service of the other kind fails the composite key (409). */
  private async insertMember(
    tx: Prisma.TransactionClient,
    locationId: string,
    dto: Omit<CreateStaffDto, 'priceLevelId' | 'serviceIds'> & {
      priceLevelId: string | null | undefined;
      serviceIds: string[];
    },
  ): Promise<StaffWithAvatar> {
    return mapPerformerKindMismatch(() =>
      tx.staff.create({
        data: {
          locationId,
          kind: dto.kind,
          name: dto.name,
          roleTitle: dto.roleTitle ?? null,
          description: normalizeStaffDescription(dto.description) ?? null,
          onlineBooking: dto.onlineBooking ?? true,
          phone: dto.phone ?? null,
          email: dto.email ?? null,
          avatarFileId: dto.avatarFileId ?? null,
          employmentType: dto.employmentType ?? null,
          taxId: dto.taxId ?? null,
          employeeNumber: dto.employeeNumber ?? null,
          payoutMethod: dto.payoutMethod ?? null,
          payoutNote: dto.payoutNote ?? null,
          priceLevelId: dto.priceLevelId ?? null,
          staffServices: dto.serviceIds.length
            ? { create: dto.serviceIds.map((serviceId) => ({ serviceId })) }
            : undefined,
        },
        include: { avatarFile: true },
      }),
    );
  }

  /** Names of the resources of the location, deleted ones excluded: numbers continue after them. */
  private async resourceNames(
    locationId: string,
    tx: Prisma.TransactionClient,
  ): Promise<string[]> {
    const rows = await tx.staff.findMany({
      where: { locationId, ...staffScopeWhere(StaffScope.RESOURCES) },
      select: { name: true },
    });
    return rows.map((row) => row.name);
  }

  /**
   * Services of a new resource when the form sent none (docs/resources-rental-tech.md, 3.1): those of the last active
   * resource with the same name without its number («Пул 4» takes those of «Пул 3»), else of the last created
   * resource, else every active service of resources. So a pool table does not get «Русский бильярд».
   */
  private async defaultResourceServiceIds(
    locationId: string,
    name: string,
  ): Promise<string[]> {
    const resources = await this.db.staff.findMany({
      where: {
        location: ACTIVE_LOCATION_WHERE,
        locationId,
        status: StaffStatus.ACTIVE,
        ...staffScopeWhere(StaffScope.RESOURCES),
      },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      select: { name: true, staffServices: { select: { serviceId: true } } },
    });
    const base = splitNumberedName(name).base.toLocaleLowerCase('ru');
    const sameName = resources.find(
      (resource) =>
        splitNumberedName(resource.name).base.toLocaleLowerCase('ru') === base,
    );
    const source = sameName ?? resources[0];
    if (source) return source.staffServices.map((item) => item.serviceId);
    return this.catalog.findServiceIdsByFilter(locationId, {
      status: ServiceStatus.ACTIVE,
      performerKind: StaffKind.RESOURCE,
    });
  }
}
