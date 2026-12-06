import { Injectable, NotFoundException } from '@nestjs/common';
import { Brand, BrandCounter, BrandCounterKind, Prisma } from '@prisma/client';
import { DatabaseService } from '../../../database/database.service.js';
import { AppCacheService } from '../../../shared/cache/app-cache.service.js';
import { CacheDependency } from '../../../shared/cache/cache-dependency.js';
import {
  ACTIVE_BRAND_WHERE,
  ACTIVE_LOCATION_WHERE,
} from '../../../shared/database/active-business.where.js';
import { OrderDirection } from '../../../shared/enums/order-direction.enum.js';
import { resolveLocationLocale } from '../../../shared/geo/resolve-location-locale.js';
import { AccessService } from '../../access/services/access.service.js';
import { AuditActionType } from '../../audit/enums/audit-action-type.enum.js';
import { AuditEntity } from '../../audit/enums/audit-entity.enum.js';
import { AuditEvent } from '../../audit/enums/audit-event.enum.js';
import { BUSINESS_AUDIT_FIELDS } from '../fields/business.fields.js';
import { AuditActor } from '../../audit/interfaces/audit-actor.interface.js';
import { diffFields } from '../../audit/utils/diff-fields.js';
import { BillingFacade } from '../../billing/billing.facade.js';
import { DomainEventPublisher } from '../../domain-events/services/domain-event-publisher.service.js';
import { LocationCreated } from '../../location/events/location.events.js';
import { BookingDeletionPolicyService } from '../../bookings/deletion-policy/services/booking-deletion-policy.service.js';
import {
  BRAND_PROFILE_CACHE,
  BRAND_PROFILE_SELECT,
} from '../cache/brand-profile.cache.js';
import {
  BrandCreated,
  BrandDeleted,
  BrandUpdated,
} from '../events/brand.events.js';
import { BrandSearchRequestDto } from '../dto/brand-search-request.dto.js';
import { CreateBrandDto } from '../dto/create-brand.dto.js';
import { UpdateBrandDto } from '../dto/update-brand.dto.js';
import { BrandSearchOrderBy } from '../enums/brand-search-order-by.enum.js';
import { BrandSearchScope } from '../interfaces/brand-search-scope.interface.js';
import { BrandWithCounts } from '../interfaces/brand-with-counts.interface.js';
import { BrandWithLogo } from '../interfaces/brand-with-logo.interface.js';
import { BrandWithLocations } from '../interfaces/brand-with-locations.interface.js';

@Injectable()
export class BrandService {
  constructor(
    private readonly db: DatabaseService,
    private readonly publisher: DomainEventPublisher,
    private readonly bookingDeletionPolicy: BookingDeletionPolicyService,
    private readonly access: AccessService,
    private readonly cache: AppCacheService,
    private readonly billing: BillingFacade,
  ) {}

  /** Creates the brand with its first location inside the caller's transaction; call `publishCreated` in the same transaction. */
  async create(
    userId: string,
    dto: CreateBrandDto,
    tx: Prisma.TransactionClient,
  ): Promise<BrandWithLocations> {
    const brand = await tx.brand.create({
      data: {
        name: dto.name,
        logoFileId: dto.logoFileId ?? null,
        locations: {
          create: {
            ...dto.location,
            ...resolveLocationLocale(dto.location),
          },
        },
      },
      include: { locations: true },
    });
    await this.access.assignInitialOwner(brand.id, userId, tx);
    const [origin] = brand.locations;
    await this.billing.startSubscription(
      brand.id,
      userId,
      { countryCode: origin.countryCode, timezone: origin.timezone },
      tx,
    );
    return brand;
  }

  async publishCreated(
    tx: Prisma.TransactionClient,
    brand: BrandWithLocations,
    actor: AuditActor,
  ): Promise<void> {
    await this.publisher.publish(tx, BrandCreated, {
      brandId: brand.id,
      actor,
      subject: { type: AuditEntity.BRAND, id: brand.id },
      data: { brandId: brand.id },
      audit: {
        entityType: AuditEntity.BRAND,
        entityId: brand.id,
        eventType: AuditEvent.BRAND_CREATED,
        actionType: AuditActionType.CREATE,
        payload: { name: brand.name },
      },
    });
    for (const location of brand.locations) {
      await this.publisher.publish(tx, LocationCreated, {
        brandId: brand.id,
        locationId: location.id,
        actor,
        subject: { type: AuditEntity.LOCATION, id: location.id },
        data: { locationId: location.id },
        audit: {
          entityType: AuditEntity.LOCATION,
          entityId: location.id,
          eventType: AuditEvent.LOCATION_CREATED,
          actionType: AuditActionType.CREATE,
          payload: { name: location.name },
        },
      });
    }
  }

  async update(
    brandId: string,
    dto: UpdateBrandDto,
    actor: AuditActor,
  ): Promise<Brand> {
    const old = await this.findById(brandId);
    const brand = await this.db.$transaction(async (tx) => {
      const updated = await tx.brand.update({
        where: { id: brandId, ...ACTIVE_BRAND_WHERE },
        data: {
          name: dto.name,
          logoFileId: dto.logoFileId,
          legalName: optionalText(dto.legalName),
          taxId: optionalText(dto.taxId),
          legalAddress: optionalText(dto.legalAddress),
        },
      });
      const changes = diffFields(old, updated, BUSINESS_AUDIT_FIELDS);
      if (changes.length > 0) {
        await this.publisher.publish(tx, BrandUpdated, {
          brandId,
          actor,
          subject: { type: AuditEntity.BRAND, id: brandId },
          data: { brandId },
          audit: {
            entityType: AuditEntity.BRAND,
            entityId: brandId,
            eventType: AuditEvent.BRAND_UPDATED,
            actionType: AuditActionType.MODIFY,
            payload: { changes },
          },
        });
      }
      return updated;
    });
    await this.cache.invalidate(CacheDependency.brandProfile(brandId));
    return brand;
  }

  /** Next certificate serial number of the brand, in the caller's transaction (see `nextNumber`). */
  nextCertificateNumber(
    tx: Prisma.TransactionClient,
    brandId: string,
  ): Promise<number> {
    return this.nextNumber(tx, brandId, BrandCounterKind.CERTIFICATE);
  }

  /** Next abonement serial number of the brand: abonements are numbered apart from certificates. */
  nextAbonementNumber(
    tx: Prisma.TransactionClient,
    brandId: string,
  ): Promise<number> {
    return this.nextNumber(tx, brandId, BrandCounterKind.ABONEMENT);
  }

  /**
   * Takes the next number of the counter. The row lock of the upsert keeps numbers unique and
   * without gaps until the transaction ends (a rollback gives the number back). Only the counter
   * row is locked, never the Brand row that booking and stock writes hold FOR SHARE.
   */
  private async nextNumber(
    tx: Prisma.TransactionClient,
    brandId: string,
    kind: BrandCounterKind,
  ): Promise<number> {
    const rows = await tx.$queryRaw<Pick<BrandCounter, 'value'>[]>`
      INSERT INTO "BrandCounter" ("brandId", "kind", "value")
      VALUES (${brandId}, ${kind}::"BrandCounterKind", 1)
      ON CONFLICT ("brandId", "kind")
      DO UPDATE SET "value" = "BrandCounter"."value" + 1
      RETURNING "value"
    `;
    return rows[0].value;
  }

  /** Whether a no-show of a booking item paid by an abonement writes the visit off. */
  async abonementNoShowWritesOff(
    brandId: string,
    tx?: Prisma.TransactionClient,
  ): Promise<boolean> {
    const brand = await (tx ?? this.db).brand.findUnique({
      where: { id: brandId },
      select: { abonementNoShowWritesOff: true },
    });
    if (!brand) throw new NotFoundException('Brand not found');
    return brand.abonementNoShowWritesOff;
  }

  /** Sets the abonement no-show setting; returns the value it had. */
  async setAbonementNoShowWritesOff(
    tx: Prisma.TransactionClient,
    brandId: string,
    writesOff: boolean,
  ): Promise<boolean> {
    const before = await this.abonementNoShowWritesOff(brandId, tx);
    await tx.brand.update({
      where: { id: brandId },
      data: { abonementNoShowWritesOff: writesOff },
    });
    return before;
  }

  async findById(brandId: string): Promise<BrandWithLogo> {
    const brand = await this.db.brand.findUnique({
      where: { id: brandId, ...ACTIVE_BRAND_WHERE },
      include: { logoFile: true },
    });
    if (!brand) throw new NotFoundException('Brand not found');
    return brand;
  }

  findPublicProfile(brandId: string) {
    return this.cache.getOrLoad(BRAND_PROFILE_CACHE, { brandId }, () =>
      this.loadPublicProfile(brandId),
    );
  }

  private async loadPublicProfile(brandId: string) {
    const brand = await this.db.brand.findUnique({
      where: { id: brandId, ...ACTIVE_BRAND_WHERE },
      select: BRAND_PROFILE_SELECT,
    });
    if (!brand) throw new NotFoundException('Brand not found');
    return brand;
  }

  async search(
    dto: BrandSearchRequestDto,
    scope: BrandSearchScope,
  ): Promise<BrandWithCounts[]> {
    const where: Prisma.BrandWhereInput = { ...ACTIVE_BRAND_WHERE };
    if (scope.brandIds !== null) where.id = { in: scope.brandIds };
    if (dto.search) where.name = { contains: dto.search, mode: 'insensitive' };
    if (dto.createdFrom || dto.createdTo) {
      where.createdAt = {};
      if (dto.createdFrom) where.createdAt.gte = new Date(dto.createdFrom);
      if (dto.createdTo) where.createdAt.lte = new Date(dto.createdTo);
    }

    return this.db.brand.findMany({
      where,
      orderBy: {
        [dto.orderBy ?? BrandSearchOrderBy.CREATED_AT]:
          dto.orderDirection ?? OrderDirection.DESC,
      },
      include: {
        logoFile: true,
        _count: {
          select: {
            locations: {
              where: {
                ...ACTIVE_LOCATION_WHERE,
                ...(scope.locationIds === null
                  ? {}
                  : {
                      id: {
                        in: scope.locationIds,
                      },
                    }),
              },
            },
            clients: true,
          },
        },
      },
    });
  }

  async delete(brandId: string, actor: AuditActor): Promise<void> {
    await this.db.$transaction(async (tx) => {
      const { count } = await tx.brand.updateMany({
        where: { id: brandId, ...ACTIVE_BRAND_WHERE },
        data: { deletedAt: new Date() },
      });
      if (count === 0) throw new NotFoundException('Brand not found');
      await this.bookingDeletionPolicy.assertBrandDeletionAllowed(brandId, tx);
      await this.billing.cancelOpenPayments(brandId, tx);
      const deleted = await tx.brand.findUniqueOrThrow({
        where: { id: brandId },
      });
      await this.publisher.publish(tx, BrandDeleted, {
        brandId,
        actor,
        subject: { type: AuditEntity.BRAND, id: brandId },
        data: { brandId },
        audit: {
          entityType: AuditEntity.BRAND,
          entityId: brandId,
          eventType: AuditEvent.BRAND_DELETED,
          actionType: AuditActionType.DELETE,
          payload: { name: deleted.name },
        },
      });
    });
    await this.cache.invalidate(CacheDependency.brandLifecycle(brandId));
  }

  /** Names by id, deleted brands included (billing history, admin lists). */
  async findNames(brandIds: string[]): Promise<Map<string, string>> {
    if (!brandIds.length) return new Map();
    const rows = await this.db.brand.findMany({
      where: { id: { in: [...new Set(brandIds)] } },
      select: { id: true, name: true },
    });
    return new Map(rows.map((r) => [r.id, r.name]));
  }

  async findName(brandId: string): Promise<string | null> {
    const brand = await this.db.brand.findUnique({
      where: { id: brandId },
      select: { name: true },
    });
    return brand?.name ?? null;
  }

  /** Admin search by brand name, deleted brands included. */
  async findIdsByName(search: string, take: number): Promise<string[]> {
    const rows = await this.db.brand.findMany({
      where: { name: { contains: search, mode: 'insensitive' } },
      select: { id: true },
      take,
    });
    return rows.map((r) => r.id);
  }

  /** Brand ids that are not deleted, from the given ones. */
  async findActiveIds(brandIds: string[]): Promise<Set<string>> {
    if (!brandIds.length) return new Set();
    const rows = await this.db.brand.findMany({
      where: { id: { in: brandIds }, ...ACTIVE_BRAND_WHERE },
      select: { id: true },
    });
    return new Set(rows.map((r) => r.id));
  }

  async acquireActiveOperationLock(
    brandId: string,
    tx: Prisma.TransactionClient,
  ): Promise<boolean> {
    const rows = await tx.$queryRaw<Pick<Brand, 'id'>[]>`
      SELECT "id" FROM "Brand"
      WHERE "id" = ${brandId} AND "deletedAt" IS NULL
      FOR SHARE
    `;
    return rows.length > 0;
  }
}

/** undefined keeps the value; null or blank clears it. */
function optionalText(
  value: string | null | undefined,
): string | null | undefined {
  if (value === undefined) return undefined;
  return value?.trim() || null;
}
