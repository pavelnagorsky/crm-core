import { Injectable } from '@nestjs/common';
import {
  DurationMode,
  Location,
  Prisma,
  StaffKind,
} from '@prisma/client';
import { DatabaseService } from '../../../../database/database.service.js';
import { CountryCurrency } from '../../../../shared/geo/country-defaults.js';
import { AccessService } from '../../../access/services/access.service.js';
import { AuditActionType } from '../../../audit/enums/audit-action-type.enum.js';
import { AuditEntity } from '../../../audit/enums/audit-entity.enum.js';
import { AuditEvent } from '../../../audit/enums/audit-event.enum.js';
import { AuditActor } from '../../../audit/interfaces/audit-actor.interface.js';
import { DomainEventPublisher } from '../../../domain-events/services/domain-event-publisher.service.js';
import { LocationService } from '../../../location/services/location.service.js';
import { ServiceCategoryCreated } from '../../../services/events/service-category.events.js';
import { ServiceCreated } from '../../../services/events/service.events.js';
import { StaffCreated } from '../../../staff/events/staff.events.js';
import { ServiceCategoriesService } from '../../../services/categories/services/service-categories.service.js';
import { ServiceWriteService } from '../../../services/service-write/services/service-write.service.js';
import { businessTypeEntry } from '../../../location/rules/business-type.rules.js';
import { serviceGuestsPayload } from '../../../services/rules/service-guests.rules.js';
import { serviceHourlyPayload } from '../../../services/rules/service-hourly-payload.rules.js';
import { StaffService } from '../../../staff/services/staff.service.js';
import { CreateBrandDto } from '../../dto/create-brand.dto.js';
import { BrandWithLocations } from '../../interfaces/brand-with-locations.interface.js';
import { BrandService } from '../../services/brand.service.js';
import { StarterEveningRuleWriter } from './starter-evening-rule.writer.js';
import { BrandStarterData } from '../interfaces/brand-starter-data.interface.js';

@Injectable()
export class BrandOnboardingService {
  constructor(
    private readonly db: DatabaseService,
    private readonly brands: BrandService,
    private readonly categories: ServiceCategoriesService,
    private readonly services: ServiceWriteService,
    private readonly staff: StaffService,
    private readonly publisher: DomainEventPublisher,
    private readonly access: AccessService,
    private readonly locations: LocationService,
    private readonly eveningRules: StarterEveningRuleWriter,
  ) {}

  /**
   * Creates the brand, its first location, starter services for the business
   * type and the owner's staff card in one transaction.
   */
  async createBrand(
    userId: string,
    dto: CreateBrandDto,
    actor: AuditActor,
  ): Promise<BrandWithLocations> {
    const brand = await this.db.$transaction(async (tx) => {
      const brand = await this.brands.create(
        userId,
        dto,
        tx,
        this.locations.firstBookingSlug(dto.location.name),
      );
      const starter = await this.createStarterData(
        brand.locations[0],
        userId,
        tx,
      );
      await this.brands.publishCreated(tx, brand, actor);
      await this.publishStarterData(tx, starter, actor);
      await this.eveningRules.createDisabled(
        tx,
        starter.location.id,
        actor,
        starter.services
          .filter((service) => service.durationMode === DurationMode.RANGE)
          .map((service) => service.id),
      );
      return brand;
    });
    await this.access.invalidateUsers([userId]);
    return brand;
  }

  private async createStarterData(
    location: Location,
    userId: string,
    tx: Prisma.TransactionClient,
  ): Promise<BrandStarterData> {
    const template =
      businessTypeEntry(location.businessType)?.starterCatalog ?? [];
    // resolveLocationLocale restricted the currency to a supported country's currency.
    const currency = location.currency as CountryCurrency;
    const categories = template.length
      ? await this.categories.createStarterCategories(
          location.id,
          template.map((category) => category.name),
          tx,
        )
      : [];
    const categoryIds = new Map(
      categories.map((category) => [category.name, category.id]),
    );
    const services = template.length
      ? await this.services.createStarterServices(
          location.id,
          template.flatMap((category) =>
            category.services.map((service, sortOrder) => ({
              categoryId: categoryIds.get(category.name)!,
              title: service.title,
              performerKind: service.performerKind,
              durationMode: service.hourly
                ? DurationMode.RANGE
                : DurationMode.FIXED,
              durationMinutes: service.durationMinutes,
              durationMinMinutes: service.hourly?.min ?? null,
              durationMaxMinutes: service.hourly?.max ?? null,
              durationStepMinutes: service.hourly?.step ?? null,
              peopleMax: service.guests?.max ?? null,
              peopleIncluded: service.guests?.included ?? null,
              extraPersonPrice: service.guests?.extra[currency] ?? null,
              price: service.prices[currency],
              sortOrder,
            })),
          ),
          tx,
        )
      : [];
    // The owner is a person: resources are added later and get the resource services.
    const staff = await this.staff.createInitialOwner(
      location.id,
      userId,
      services
        .filter((service) => service.performerKind === StaffKind.PERSON)
        .map((service) => service.id),
      tx,
    );
    return { location, categories, services, staff };
  }

  private async publishStarterData(
    tx: Prisma.TransactionClient,
    { location, categories, services, staff }: BrandStarterData,
    actor: AuditActor,
  ): Promise<void> {
    const base = {
      brandId: location.brandId,
      locationId: location.id,
      actor,
    };
    await this.publisher.publish(tx, StaffCreated, {
      ...base,
      subject: { type: AuditEntity.STAFF, id: staff.id },
      data: { staffId: staff.id },
      audit: {
        entityType: AuditEntity.STAFF,
        entityId: staff.id,
        eventType: AuditEvent.STAFF_CREATED,
        actionType: AuditActionType.CREATE,
        payload: { name: staff.name },
      },
    });
    for (const category of categories) {
      await this.publisher.publish(tx, ServiceCategoryCreated, {
        ...base,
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
    for (const service of services) {
      await this.publisher.publish(tx, ServiceCreated, {
        ...base,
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
            ...serviceGuestsPayload(service),
            currency: location.currency,
            categoryName: categories.find(
              (category) => category.id === service.categoryId,
            )?.name,
          },
        },
      });
    }
  }
}
