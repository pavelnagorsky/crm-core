import { Injectable } from '@nestjs/common';
import { BusinessRole, Prisma, UserRole } from '@prisma/client';
import { PERMISSIONS_VERSION } from '../constants/permissions-version.js';
import { DatabaseService } from '../../../database/database.service.js';
import { AppCacheService } from '../../../shared/cache/app-cache.service.js';
import { CacheDependency } from '../../../shared/cache/cache-dependency.js';
import { USER_ACCESS_CACHE } from '../cache/user-access.cache.js';
import { UserAccess } from '../interfaces/user-access.interface.js';
import {
  ACTIVE_BRAND_WHERE,
  ACTIVE_LOCATION_WHERE,
} from '../../../shared/database/active-business.where.js';
import { PermissionCalculator } from '../calculators/permission.calculator.js';
import { AuditService } from '../../audit/services/audit.service.js';
import { UserService } from '../../user/services/user.service.js';
import { AuditActor } from '../../audit/interfaces/audit-actor.interface.js';
import { AuditActorRole } from '../../audit/enums/audit-actor-role.enum.js';
import { BookingReadAccess } from '../interfaces/booking-read-access.interface.js';
import { Claim } from '../enums/claim.enum.js';
import { PermissionScope } from '../enums/permission-scope.enum.js';
import { hasGrant, Read, Write } from '../utils/permission.js';

@Injectable()
export class AccessService {
  constructor(
    private readonly db: DatabaseService,
    private readonly compute: PermissionCalculator,
    private readonly audit: AuditService,
    private readonly users: UserService,
    private readonly cache: AppCacheService,
  ) {}

  /** Access of a signed-in user, from the shared cache; `null` when the user does not exist. */
  userAccess(userId: string): Promise<UserAccess | null> {
    return this.cache.getOrLoad(USER_ACCESS_CACHE, { userId }, () =>
      this.loadUserAccess(userId),
    );
  }

  /** Call after the commit of a change to the access of these users. */
  async invalidateUsers(userIds: readonly string[]): Promise<void> {
    await Promise.all(
      [...new Set(userIds)].map((userId) =>
        this.cache.invalidate(CacheDependency.userAccess(userId)),
      ),
    );
  }

  /** Call after the commit of a change that affects everyone with access to the brand. */
  invalidateBrand(brandId: string): Promise<void> {
    return this.cache.invalidate(CacheDependency.brandAccess(brandId));
  }

  private async loadUserAccess(userId: string): Promise<UserAccess | null> {
    const user = await this.db.user.findUnique({
      where: { id: userId },
      select: { role: true, sessionsRevokedAt: true },
    });
    if (!user) return null;
    const { brandMemberships, locationMemberships, permissions } =
      await this.resolvePermissions(userId, user.role);
    return {
      role: user.role,
      sessionsRevokedAt: user.sessionsRevokedAt?.getTime() ?? null,
      brandMemberships,
      locationMemberships,
      permissions,
    };
  }

  async resolvePermissions(
    userId: string,
    platformRole: UserRole,
    tx: Prisma.TransactionClient = this.db,
  ) {
    const [brands, local] = await Promise.all([
      tx.brandMembership.findMany({
        where: {
          userId,
          role: { not: BusinessRole.STAFF },
          brand: ACTIVE_BRAND_WHERE,
        },
        select: {
          brandId: true,
          role: true,
          brand: {
            select: {
              locations: {
                where: ACTIVE_LOCATION_WHERE,
                select: { id: true, brandId: true },
              },
            },
          },
        },
      }),
      tx.locationMembership.findMany({
        where: { userId, location: ACTIVE_LOCATION_WHERE },
        select: {
          locationId: true,
          role: true,
          location: { select: { id: true, brandId: true } },
        },
      }),
    ]);
    const locations = [
      ...new Map(
        [
          ...brands.flatMap((row) => row.brand.locations),
          ...local.map((row) => row.location),
        ].map((row) => [row.id, row]),
      ).values(),
    ];
    const activeBrandIds = brands.map((row) => row.brandId);
    const brandIds = [
      ...new Set([...activeBrandIds, ...locations.map((row) => row.brandId)]),
    ];
    const locationIds = locations.map((row) => row.id);
    const [brandOverrides, locationOverrides] = await Promise.all([
      tx.brandPermissionOverride.findMany({
        where: { brandId: { in: brandIds } },
      }),
      tx.locationPermissionOverride.findMany({
        where: { locationId: { in: locationIds } },
      }),
    ]);
    const brandMemberships = brands.map(({ brandId, role }) => ({
      brandId,
      role,
    }));
    const locationMemberships = local.map((row) => ({
      locationId: row.locationId,
      brandId: row.location.brandId,
      role: row.role,
      inherited: false,
    }));
    const permissions = this.compute.claims(
      brandMemberships,
      locationMemberships,
      locations,
      brandOverrides,
      locationOverrides,
      platformRole,
    );
    return {
      brandMemberships,
      permissions,
      permissionsVersion: PERMISSIONS_VERSION,
      locationMemberships: [
        ...locationMemberships,
        ...locations.flatMap((location) =>
          brandMemberships
            .filter((row) => row.brandId === location.brandId)
            .map((row) => ({
              locationId: location.id,
              brandId: location.brandId,
              role: row.role,
              inherited: true,
            })),
        ),
      ],
    };
  }

  async lockBrand(
    brandId: string,
    tx: Prisma.TransactionClient,
  ): Promise<void> {
    await tx.accessState.upsert({
      where: { brandId },
      create: { brandId },
      update: {},
    });
    await tx.$queryRaw`SELECT "brandId" FROM "AccessState" WHERE "brandId" = ${brandId} FOR UPDATE`;
  }

  async recordChange(
    brandId: string,
    actorId: string,
    action: string,
    targetId: string | null,
    payload: unknown,
    tx: Prisma.TransactionClient,
    locationId?: string,
  ) {
    await tx.accessState.update({
      where: { brandId },
      data: { revision: { increment: 1 } },
    });
    const change = await tx.accessAudit.create({
      data: {
        brandId,
        actorId,
        action,
        targetId,
        payload: JSON.parse(JSON.stringify(payload)) as Prisma.InputJsonValue,
        locationId,
      },
    });
    let actor: AuditActor = { name: 'Система', role: AuditActorRole.SYSTEM };
    if (actorId !== 'system') {
      const user = await this.users.findById(actorId, tx);
      const membership = await tx.brandMembership.findUnique({
        where: { userId_brandId: { userId: actorId, brandId } },
      });
      actor = {
        id: actorId,
        name:
          [user.firstName, user.lastName].filter(Boolean).join(' ') ||
          user.email ||
          'Пользователь',
        role:
          user.role === UserRole.ADMIN
            ? AuditActorRole.SUPPORT
            : membership?.role === BusinessRole.OWNER
              ? AuditActorRole.OWNER
              : membership
                ? AuditActorRole.STAFF
                : AuditActorRole.UNKNOWN,
      };
    }
    await this.audit.recordAccessChange(change, actor, tx);
    return change;
  }

  async assignInitialOwner(
    brandId: string,
    userId: string,
    tx: Prisma.TransactionClient,
  ) {
    await this.lockBrand(brandId, tx);
    return tx.brandMembership.create({
      data: { brandId, userId, role: BusinessRole.OWNER },
    });
  }

  async revokeStaffAccess(
    brandId: string,
    locationId: string,
    staffId: string,
    userId: string | null,
    tx: Prisma.TransactionClient,
    actorId = 'system',
  ) {
    await this.lockBrand(brandId, tx);
    const revoked = userId
      ? await tx.locationMembership.deleteMany({
          where: { locationId, userId, role: BusinessRole.STAFF },
        })
      : { count: 0 };
    await tx.accessInvitation.updateMany({
      where: {
        brandId,
        acceptedAt: null,
        revokedAt: null,
        grants: { some: { staffId } },
      },
      data: { revokedAt: new Date() },
    });
    await this.recordChange(
      brandId,
      actorId,
      'STAFF_ACCESS_REVOKED',
      staffId,
      { userId },
      tx,
      locationId,
    );
    return revoked.count > 0;
  }

  /**
   * Users who see bookings of the location, with how much: members of the location and of its
   * brand plus `extraUserIds` (staff accounts of a booking). Users without access are absent.
   */
  async bookingReaders(
    locationId: string,
    extraUserIds: string[] = [],
  ): Promise<Map<string, BookingReadAccess>> {
    const result = new Map<string, BookingReadAccess>();
    const location = await this.db.location.findFirst({
      where: { id: locationId, ...ACTIVE_LOCATION_WHERE },
      select: { brandId: true },
    });
    if (!location) return result;
    const [local, brand] = await Promise.all([
      this.db.locationMembership.findMany({
        where: { locationId },
        select: { userId: true },
      }),
      this.db.brandMembership.findMany({
        where: { brandId: location.brandId, role: { not: BusinessRole.STAFF } },
        select: { userId: true },
      }),
    ]);
    const candidates = [
      ...new Set([
        ...[...local, ...brand].map((row) => row.userId),
        ...extraUserIds,
      ]),
    ];
    const access = await Promise.all(
      candidates.map((userId) => this.bookingReadAccess(userId, locationId)),
    );
    candidates.forEach((userId, index) => {
      const entry = access[index];
      if (entry) result.set(userId, entry);
    });
    return result;
  }

  /** The user's access to bookings of the location now; null when they see none there. */
  async bookingReadAccess(
    userId: string,
    locationId: string,
  ): Promise<BookingReadAccess | null> {
    const { permissions } = await this.resolvePermissions(
      userId,
      UserRole.USER,
    );
    const prefix = `${PermissionScope.LOCATION}:`;
    let locationCount = 0;
    let here: Omit<BookingReadAccess, 'locationCount'> | null = null;
    for (const [scope, grants] of Object.entries(permissions)) {
      if (!scope.startsWith(prefix) || !grants || Array.isArray(grants))
        continue;
      const all = hasGrant(grants, Read(Claim.BOOKING));
      if (!all && !hasGrant(grants, Read(Claim.BOOKING_OWN))) continue;
      locationCount++;
      if (scope === `${prefix}${locationId}`)
        here = {
          all,
          manageSettings: hasGrant(grants, Write(Claim.LOCATION_SETTINGS)),
          inventory: hasGrant(grants, Read(Claim.INVENTORY)),
        };
    }
    return here && { ...here, locationCount };
  }

  /** Owners per brand, oldest membership first. Brands without owners are absent. */
  async findOwnerIdsByBrands(
    brandIds: string[],
  ): Promise<Map<string, string[]>> {
    const result = new Map<string, string[]>();
    if (!brandIds.length) return result;
    const rows = await this.db.brandMembership.findMany({
      where: {
        brandId: { in: [...new Set(brandIds)] },
        role: BusinessRole.OWNER,
      },
      select: { brandId: true, userId: true },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    });
    for (const row of rows)
      result.set(row.brandId, [...(result.get(row.brandId) ?? []), row.userId]);
    return result;
  }

  /** Brands the users own, for the admin search by owner email. */
  async findBrandIdsOwnedBy(userIds: string[]): Promise<string[]> {
    if (!userIds.length) return [];
    const rows = await this.db.brandMembership.findMany({
      where: {
        userId: { in: [...new Set(userIds)] },
        role: BusinessRole.OWNER,
      },
      select: { brandId: true },
    });
    return [...new Set(rows.map((row) => row.brandId))];
  }

  async memberUserIds(brandId: string) {
    const rows = await this.db.brandMembership.findMany({
      where: { brandId },
      select: { userId: true },
    });
    return rows.map((row) => row.userId);
  }
}
