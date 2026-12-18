import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { DatabaseService } from '../../../database/database.service.js';
import { AppCacheService } from '../../../shared/cache/app-cache.service.js';
import { CacheDependency } from '../../../shared/cache/cache-dependency.js';
import { AuditActionType } from '../../audit/enums/audit-action-type.enum.js';
import { AuditEntity } from '../../audit/enums/audit-entity.enum.js';
import { AuditEvent } from '../../audit/enums/audit-event.enum.js';
import { AuditActor } from '../../audit/interfaces/audit-actor.interface.js';
import { AuditPayload } from '../../audit/interfaces/audit-payload.interface.js';
import { ServicePricesUpdatedPayload } from '../../audit/interfaces/service-prices-updated-payload.interface.js';
import { DomainEventType } from '../../domain-events/interfaces/domain-event-type.interface.js';
import { DomainEventPublisher } from '../../domain-events/services/domain-event-publisher.service.js';
import { ServiceCatalogFacade } from '../../services/catalog/service-catalog.facade.js';
import { StaffService } from '../../staff/services/staff.service.js';
import {
  ServicePricesUpdated,
  StaffPricesUpdated,
} from '../events/service-price.events.js';
import { SetServiceLevelPricesDto } from '../dto/set-service-level-prices.dto.js';
import { SetServiceStaffPricesDto } from '../dto/set-service-staff-prices.dto.js';
import { SetStaffServiceSetupDto } from '../dto/set-staff-service-setup.dto.js';
import { SetStaffServicePricesDto } from '../dto/set-staff-service-prices.dto.js';
import { ServicePricesView } from '../interfaces/service-prices-view.interface.js';
import { StaffServicePricesView } from '../interfaces/staff-service-prices-view.interface.js';
import { priceChanges } from '../rules/price-audit.rules.js';
import {
  buildServicePricesView,
  buildStaffServicePricesView,
} from '../rules/service-prices.rules.js';
import { PriceLevelReadService } from './price-level-read.service.js';
import { PriceLevelsService } from './price-levels.service.js';
import { scopeOfKind } from '../../staff/rules/staff-scope.rules.js';

/** Cabinet price cards: the prices of one service and the personal prices of one staff member. */
@Injectable()
export class ServicePricesService {
  constructor(
    private readonly db: DatabaseService,
    private readonly levels: PriceLevelReadService,
    private readonly levelsWrite: PriceLevelsService,
    private readonly staff: StaffService,
    private readonly catalog: ServiceCatalogFacade,
    private readonly cache: AppCacheService,
    private readonly publisher: DomainEventPublisher,
  ) {}

  async getServicePrices(
    locationId: string,
    serviceId: string,
  ): Promise<ServicePricesView> {
    const service = await this.catalog.findServiceById(locationId, serviceId);
    const [levels, levelPrices, staffRows, staffCounts] = await Promise.all([
      this.levels.listLevels(locationId),
      this.levels.listLevelPricesForService(serviceId),
      this.staff.listServicePriceRows(locationId, serviceId),
      this.staff.countByPriceLevel(
        locationId,
        scopeOfKind(service.performerKind),
      ),
    ]);
    return buildServicePricesView({
      serviceId,
      basePrice: service.price,
      levels,
      levelPrices,
      staffRows,
      staffCounts,
    });
  }

  async setLevelPrices(
    locationId: string,
    serviceId: string,
    dto: SetServiceLevelPricesDto,
    actor: AuditActor,
  ): Promise<ServicePricesView> {
    const service = await this.catalog.findServiceById(locationId, serviceId);
    await this.db.$transaction(async (tx) => {
      const { before, names } = await this.levelsWrite.setServiceLevelPrices(
        locationId,
        serviceId,
        dto.items,
        tx,
      );
      const levelChanges = priceChanges(
        names,
        before,
        new Map(dto.items.map((item) => [item.levelId, item.price])),
      );
      if (levelChanges.length > 0)
        await this.publishServicePrices(tx, locationId, serviceId, actor, {
          title: service.title,
          levelChanges,
        });
    });
    await this.cache.invalidate(CacheDependency.pricing(locationId));
    return this.getServicePrices(locationId, serviceId);
  }

  async setStaffPrices(
    locationId: string,
    serviceId: string,
    dto: SetServiceStaffPricesDto,
    actor: AuditActor,
  ): Promise<ServicePricesView> {
    const service = await this.catalog.findServiceById(locationId, serviceId);
    const rows = await this.staff.listServicePriceRows(locationId, serviceId);
    const prices = new Map(dto.items.map((item) => [item.staffId, item.price]));
    await this.db.$transaction(async (tx) => {
      const before = await this.staff.setPricesForService(
        locationId,
        serviceId,
        prices,
        tx,
      );
      const staffChanges = priceChanges(
        new Map(rows.map(({ staff }) => [staff.id, staff.name])),
        before,
        prices,
      );
      if (staffChanges.length > 0)
        await this.publishServicePrices(tx, locationId, serviceId, actor, {
          title: service.title,
          staffChanges,
        });
    });
    await this.cache.invalidate(CacheDependency.pricing(locationId));
    return this.getServicePrices(locationId, serviceId);
  }

  async getStaffServicePrices(
    locationId: string,
    staffId: string,
  ): Promise<StaffServicePricesView> {
    const profile = await this.staff.readServicePrices(locationId, staffId);
    const serviceIds = profile.items.map((item) => item.serviceId);
    const [services, levelPrices] = await Promise.all([
      this.catalog.findServicePriceEntries(locationId, serviceIds),
      profile.priceLevelId
        ? this.levels.listLevelPricesOfLevel(profile.priceLevelId, serviceIds)
        : Promise.resolve([]),
    ]);
    return buildStaffServicePricesView({
      staffId,
      levelId: profile.priceLevelId,
      services,
      levelPrices,
      personalPrices: new Map(
        profile.items.map((item) => [item.serviceId, item.personalPrice]),
      ),
    });
  }

  async setStaffServicePrices(
    locationId: string,
    staffId: string,
    dto: SetStaffServicePricesDto,
    actor: AuditActor,
  ): Promise<StaffServicePricesView> {
    const prices = new Map(
      dto.items.map((item) => [item.serviceId, item.price]),
    );
    await this.db.$transaction(async (tx) => {
      const before = await this.staff.setServicePrices(
        locationId,
        staffId,
        prices,
        tx,
      );
      const [services, staffName] = await Promise.all([
        this.catalog.findServicePriceEntries(locationId, [...prices.keys()]),
        this.staff.namesByIds([staffId]),
      ]);
      const changes = priceChanges(
        new Map(services.map((service) => [service.id, service.title])),
        before,
        prices,
      );
      if (changes.length > 0)
        await this.publish(
          tx,
          StaffPricesUpdated,
          { staffId },
          locationId,
          { type: AuditEntity.STAFF, id: staffId },
          actor,
          {
            eventType: AuditEvent.STAFF_PRICES_UPDATED,
            payload: { title: staffName.get(staffId) ?? staffId, changes },
          },
        );
    });
    await this.cache.invalidate(CacheDependency.pricing(locationId));
    return this.getStaffServicePrices(locationId, staffId);
  }

  /**
   * The "services and prices" table of a staff member in one save: services, price level and
   * personal prices, one transaction, one StaffUpdated event. The caller has checked pricing:write
   * for the level and the personal prices.
   */
  async setStaffServiceSetup(
    locationId: string,
    staffId: string,
    dto: SetStaffServiceSetupDto,
    actor: AuditActor,
  ): Promise<void> {
    const serviceIds = dto.services.map((item) => item.serviceId);
    await this.catalog.assertServiceIdsInLocation(locationId, serviceIds);
    const prices = new Map(
      dto.services
        .filter((item) => item.personalPrice !== undefined)
        .map((item) => [item.serviceId, item.personalPrice ?? null]),
    );
    await this.staff.setServiceSetup(
      locationId,
      staffId,
      { priceLevelId: dto.priceLevelId, serviceIds },
      actor,
      async (tx) => {
        if (prices.size === 0) return [];
        const before = await this.staff.setServicePrices(
          locationId,
          staffId,
          prices,
          tx,
        );
        const services = await this.catalog.findServicePriceEntries(
          locationId,
          [...prices.keys()],
        );
        return priceChanges(
          new Map(services.map((service) => [service.id, service.title])),
          before,
          prices,
        );
      },
    );
  }

  private publishServicePrices(
    tx: Prisma.TransactionClient,
    locationId: string,
    serviceId: string,
    actor: AuditActor,
    payload: ServicePricesUpdatedPayload,
  ): Promise<void> {
    return this.publish(
      tx,
      ServicePricesUpdated,
      { serviceId },
      locationId,
      { type: AuditEntity.SERVICE, id: serviceId },
      actor,
      { eventType: AuditEvent.SERVICE_PRICES_UPDATED, payload },
    );
  }

  private async publish<TData>(
    tx: Prisma.TransactionClient,
    event: DomainEventType<TData>,
    data: TData,
    locationId: string,
    subject: { type: AuditEntity; id: string },
    actor: AuditActor,
    audit: { eventType: AuditEvent; payload: AuditPayload },
  ): Promise<void> {
    await this.publisher.publish(tx, event, {
      locationId,
      actor,
      subject,
      data,
      audit: {
        entityType: subject.type,
        entityId: subject.id,
        actionType: AuditActionType.MODIFY,
        ...audit,
      },
    });
  }
}
