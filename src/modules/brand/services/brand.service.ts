import { Injectable, NotFoundException } from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { Brand, Prisma } from '@prisma/client';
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
import { AUDIT_EVENT } from '../../audit/constants/audit.constants.js';
import { AuditActionType } from '../../audit/enums/audit-action-type.enum.js';
import { AuditEntity } from '../../audit/enums/audit-entity.enum.js';
import { AuditEvent } from '../../audit/enums/audit-event.enum.js';
import { BUSINESS_AUDIT_FIELDS } from '../../audit/fields/business.fields.js';
import { AuditActor } from '../../audit/interfaces/audit-actor.interface.js';
import { AuditLogEvent } from '../../audit/interfaces/audit-log-event.interface.js';
import { diffFields } from '../../audit/utils/diff-fields.js';
import { TokenEpochRegistryService } from '../../auth/services/token-epoch-registry.service.js';
import { BillingFacade } from '../../billing/billing.facade.js';
import { BookingDeletionPolicyService } from '../../bookings/deletion-policy/services/booking-deletion-policy.service.js';
import {
  BRAND_PROFILE_CACHE,
  BRAND_PROFILE_SELECT,
} from '../cache/brand-profile.cache.js';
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
    private readonly eventEmitter: EventEmitter2,
    private readonly tokenEpochRegistry: TokenEpochRegistryService,
    private readonly bookingDeletionPolicy: BookingDeletionPolicyService,
    private readonly access: AccessService,
    private readonly cache: AppCacheService,
    private readonly billing: BillingFacade,
  ) {}

  /** Creates the brand with its first location inside the caller's transaction; call `recordCreated` after commit. */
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
    await this.tokenEpochRegistry.bump(userId, tx);
    const [origin] = brand.locations;
    await this.billing.startSubscription(
      brand.id,
      userId,
      { countryCode: origin.countryCode, timezone: origin.timezone },
      tx,
    );
    return brand;
  }

  recordCreated(brand: BrandWithLocations, actor: AuditActor): void {
    this.eventEmitter.emit(AUDIT_EVENT, {
      brandId: brand.id,
      entityType: AuditEntity.BRAND,
      entityId: brand.id,
      eventType: AuditEvent.BRAND_CREATED,
      actionType: AuditActionType.CREATE,
      occurredAt: new Date(),
      actor,
      payload: { name: brand.name },
    } satisfies AuditLogEvent);
    for (const location of brand.locations) {
      this.eventEmitter.emit(AUDIT_EVENT, {
        brandId: brand.id,
        locationId: location.id,
        entityType: AuditEntity.LOCATION,
        entityId: location.id,
        eventType: AuditEvent.LOCATION_CREATED,
        actionType: AuditActionType.CREATE,
        occurredAt: new Date(),
        actor,
        payload: { name: location.name },
      } satisfies AuditLogEvent);
    }
  }

  async update(
    brandId: string,
    dto: UpdateBrandDto,
    actor: AuditActor,
  ): Promise<Brand> {
    const old = await this.findById(brandId);
    const brand = await this.db.brand.update({
      where: { id: brandId, ...ACTIVE_BRAND_WHERE },
      data: {
        name: dto.name,
        logoFileId: dto.logoFileId,
        legalName: optionalText(dto.legalName),
        taxId: optionalText(dto.taxId),
        legalAddress: optionalText(dto.legalAddress),
      },
    });
    await this.cache.invalidate(CacheDependency.brandProfile(brandId));
    const changes = diffFields(old, brand, BUSINESS_AUDIT_FIELDS);
    if (changes.length > 0) {
      this.eventEmitter.emit(AUDIT_EVENT, {
        brandId,
        entityType: AuditEntity.BRAND,
        entityId: brandId,
        eventType: AuditEvent.BRAND_UPDATED,
        actionType: AuditActionType.MODIFY,
        occurredAt: new Date(),
        actor,
        payload: { changes },
      } satisfies AuditLogEvent);
    }
    return brand;
  }

  /**
   * Takes the next certificate serial number of the brand inside the caller's transaction.
   * The row lock of the UPDATE keeps numbers unique and without gaps until the transaction ends.
   */
  async nextCertificateNumber(
    tx: Prisma.TransactionClient,
    brandId: string,
  ): Promise<number> {
    const rows = await tx.$queryRaw<{ lastCertificateNumber: number }[]>`
      UPDATE "Brand" SET "lastCertificateNumber" = "lastCertificateNumber" + 1
      WHERE "id" = ${brandId}
      RETURNING "lastCertificateNumber"
    `;
    if (!rows.length) throw new NotFoundException('Brand not found');
    return rows[0].lastCertificateNumber;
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
    const brand = await this.db.$transaction(async (tx) => {
      const { count } = await tx.brand.updateMany({
        where: { id: brandId, ...ACTIVE_BRAND_WHERE },
        data: { deletedAt: new Date() },
      });
      if (count === 0) throw new NotFoundException('Brand not found');
      await this.bookingDeletionPolicy.assertBrandDeletionAllowed(brandId, tx);
      await this.billing.cancelOpenPayments(brandId, tx);
      return tx.brand.findUniqueOrThrow({ where: { id: brandId } });
    });
    await this.cache.invalidate(CacheDependency.brandLifecycle(brandId));
    this.eventEmitter.emit(AUDIT_EVENT, {
      brandId,
      entityType: AuditEntity.BRAND,
      entityId: brandId,
      eventType: AuditEvent.BRAND_DELETED,
      actionType: AuditActionType.DELETE,
      occurredAt: new Date(),
      actor,
      payload: { name: brand.name },
    } satisfies AuditLogEvent);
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

  async findMemberUserIds(brandId: string): Promise<string[]> {
    return this.access.memberUserIds(brandId);
  }
}

/** undefined keeps the value; null or blank clears it. */
function optionalText(
  value: string | null | undefined,
): string | null | undefined {
  if (value === undefined) return undefined;
  return value?.trim() || null;
}
