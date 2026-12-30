import { Injectable } from '@nestjs/common';
import { BusinessRole, Prisma, StaffStatus, UserRole } from '@prisma/client';
import { requireTransaction } from '../../../shared/database/transactions/transaction-context.js';
import { PERMISSIONS_VERSION } from '../constants/permissions-version.js';
import { DatabaseService } from '../../../database/database.service.js';
import { AppCacheService } from '../../../shared/cache/app-cache.service.js';
import { CacheDependency } from '../../../shared/cache/cache-dependency.js';
import { USER_ACCESS_CACHE } from '../cache/user-access.cache.js';
import { UserAccess } from '../interfaces/user-access.interface.js';
import {
  ACTIVE_BRAND_WHERE,
  ACTIVE_LOCATION_WHERE,
} from '../../../shared/database/fragments/active-business.where.js';
import { PermissionCalculator } from '../calculators/permission.calculator.js';
import { AuditService } from '../../audit/services/audit.service.js';
import { UserService } from '../../user/services/user.service.js';
import { AuditActor } from '../../audit/interfaces/audit-actor.interface.js';
import { AuditActorRole } from '../../audit/enums/audit-actor-role.enum.js';
import { Claim } from '../enums/claim.enum.js';
import { PermissionScope } from '../enums/permission-scope.enum.js';
import { Permission } from '../interfaces/permission.interface.js';
import { PermissionClaims } from '../interfaces/permission-claims.interface.js';
import { PermissionGrants } from '../interfaces/permission-grants.interface.js';
import { StaffNotificationAccess } from '../interfaces/staff-notification-access.interface.js';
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

  /** Someone accepted an invitation to the brand: the team works in the cabinet. */
  async hasAcceptedInvitation(brandId: string): Promise<boolean> {
    return (
      (await this.db.accessInvitation.count({
        where: { brandId, acceptedAt: { not: null } },
      })) > 0
    );
  }

  /** Access of a signed-in user, from the shared cache; `null` when the user does not exist. */
  userAccess(userId: string): Promise<UserAccess | null> {
    return this.cache.getOrLoad(USER_ACCESS_CACHE, { userId }, () =>
      this.loadUserAccess(userId),
    );
  }

  /** The same past the cache: for what stays with the person after their access is gone. */
  freshUserAccess(userId: string): Promise<UserAccess | null> {
    return this.loadUserAccess(userId);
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
      select: { role: true, sessionsRevokedAt: true, signedOutAt: true },
    });
    if (!user) return null;
    const { brandMemberships, locationMemberships, permissions } =
      await this.resolvePermissions(userId, user.role);
    return {
      role: user.role,
      sessionsRevokedAt: user.sessionsRevokedAt?.getTime() ?? null,
      signedOutAt: user.signedOutAt?.getTime() ?? null,
      brandMemberships,
      locationMemberships,
      permissions,
    };
  }

  async resolvePermissions(userId: string, platformRole: UserRole) {
    const [brands, local] = await Promise.all([
      this.db.brandMembership.findMany({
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
      this.db.locationMembership.findMany({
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
      this.db.brandPermissionOverride.findMany({
        where: { brandId: { in: brandIds } },
      }),
      this.db.locationPermissionOverride.findMany({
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

  async lockBrand(brandId: string): Promise<void> {
    requireTransaction();
    await this.db.accessState.upsert({
      where: { brandId },
      create: { brandId },
      update: {},
    });
    await this.db
      .$queryRaw`SELECT "brandId" FROM "AccessState" WHERE "brandId" = ${brandId} FOR UPDATE`;
  }

  async recordChange(
    brandId: string,
    actorId: string,
    action: string,
    targetId: string | null,
    payload: unknown,
    locationId?: string,
  ) {
    requireTransaction();
    await this.db.accessState.update({
      where: { brandId },
      data: { revision: { increment: 1 } },
    });
    const change = await this.db.accessAudit.create({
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
      const user = await this.users.findById(actorId);
      const membership = await this.db.brandMembership.findUnique({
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
    await this.audit.recordAccessChange(change, actor);
    return change;
  }

  async assignInitialOwner(brandId: string, userId: string) {
    requireTransaction();
    await this.lockBrand(brandId);
    return this.db.brandMembership.create({
      data: { brandId, userId, role: BusinessRole.OWNER },
    });
  }

  async revokeStaffAccess(
    brandId: string,
    locationId: string,
    staffId: string,
    userId: string | null,
    actorId = 'system',
  ) {
    requireTransaction();
    await this.lockBrand(brandId);
    const revoked = userId
      ? await this.db.locationMembership.deleteMany({
          where: { locationId, userId, role: BusinessRole.STAFF },
        })
      : { count: 0 };
    await this.db.accessInvitation.updateMany({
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
      locationId,
    );
    return revoked.count > 0;
  }

  /**
   * People who may get staff notifications of the location, with what: members of the location and
   * of its brand plus `extraUserIds` (staff accounts of a booking, an inviter). People with nothing
   * in the location are absent.
   */
  async staffNotificationReaders(
    locationId: string,
    extraUserIds: string[] = [],
  ): Promise<Map<string, StaffNotificationAccess>> {
    const location = await this.db.location.findFirst({
      where: { id: locationId, ...ACTIVE_LOCATION_WHERE },
      select: { brandId: true },
    });
    if (!location) return new Map();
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
    return this.accessOf(
      [...local, ...brand].map((row) => row.userId),
      extraUserIds,
      (userId) => this.staffNotificationAccess(userId, locationId),
    );
  }

  /**
   * People who may get staff notifications of the whole brand: its owners plus `extraUserIds`
   * (an inviter). People with nothing in the brand are absent.
   */
  async staffNotificationBrandReaders(
    brandId: string,
    extraUserIds: string[] = [],
  ): Promise<Map<string, StaffNotificationAccess>> {
    const owners = (await this.findOwnerIdsByBrands([brandId])).get(brandId);
    return this.accessOf(owners ?? [], extraUserIds, (userId) =>
      this.staffNotificationBrandAccess(userId, brandId),
    );
  }

  /** What staff notifications the person may get in the location now; null: nothing there. */
  async staffNotificationAccess(
    userId: string,
    locationId: string,
  ): Promise<StaffNotificationAccess | null> {
    const { permissions, brandMemberships, locationMemberships } =
      await this.resolvePermissions(userId, UserRole.USER);
    const grants = locationGrants(permissions);
    const here = grants.get(locationId);
    if (!here) return null;
    const brandId = locationMemberships.find(
      (row) => row.locationId === locationId,
    )?.brandId;
    return {
      ...accessFlags([here], sharedGrants(permissions, brandId)),
      master: await this.isMaster(userId, [locationId]),
      owner: isOwner(brandMemberships, brandId),
      locationCount: grants.size,
    };
  }

  /**
   * What staff notifications of the whole brand the person may get: a flag is on when any location
   * of the brand has it. Null when they have nothing in the brand.
   */
  async staffNotificationBrandAccess(
    userId: string,
    brandId: string,
  ): Promise<StaffNotificationAccess | null> {
    const { permissions, brandMemberships, locationMemberships } =
      await this.resolvePermissions(userId, UserRole.USER);
    const grants = locationGrants(permissions);
    const inBrand = new Set(
      locationMemberships
        .filter((row) => row.brandId === brandId)
        .map((row) => row.locationId),
    );
    const here = [...grants]
      .filter(([locationId]) => inBrand.has(locationId))
      .map(([, value]) => value);
    const owner = isOwner(brandMemberships, brandId);
    if (!here.length && !owner) return null;
    return {
      ...accessFlags(here, sharedGrants(permissions, brandId)),
      master: await this.isMaster(userId, [...inBrand]),
      owner,
      locationCount: grants.size,
    };
  }

  /** The person is an active staff member in one of the locations. */
  private async isMaster(
    userId: string,
    locationIds: string[],
  ): Promise<boolean> {
    const staff = await this.db.staff.findFirst({
      where: {
        userId,
        locationId: { in: locationIds },
        status: StaffStatus.ACTIVE,
      },
      select: { id: true },
    });
    return !!staff;
  }

  private async accessOf(
    members: string[],
    extraUserIds: string[],
    load: (userId: string) => Promise<StaffNotificationAccess | null>,
  ): Promise<Map<string, StaffNotificationAccess>> {
    const candidates = [...new Set([...members, ...extraUserIds])];
    const access = await Promise.all(candidates.map(load));
    const result = new Map<string, StaffNotificationAccess>();
    candidates.forEach((userId, index) => {
      const entry = access[index];
      if (entry) result.set(userId, entry);
    });
    return result;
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

  /**
   * The person manages the brand or the location (owner or manager), so removing the staff
   * role of the location leaves their access in place.
   */
  async keepsManagementRole(
    brandId: string,
    locationId: string,
    userId: string,
  ): Promise<boolean> {
    const [brand, location] = await Promise.all([
      this.db.brandMembership.count({
        where: { brandId, userId, role: { not: BusinessRole.STAFF } },
      }),
      this.db.locationMembership.count({
        where: { locationId, userId, role: { not: BusinessRole.STAFF } },
      }),
    ]);
    return brand + location > 0;
  }

  async memberUserIds(brandId: string) {
    const rows = await this.db.brandMembership.findMany({
      where: { brandId },
      select: { userId: true },
    });
    return rows.map((row) => row.userId);
  }
}

/** Grants per location where the person has any. */
function locationGrants(
  permissions: PermissionClaims,
): Map<string, PermissionGrants> {
  const prefix = `${PermissionScope.LOCATION}:`;
  const result = new Map<string, PermissionGrants>();
  for (const [scope, grants] of Object.entries(permissions)) {
    if (!scope.startsWith(prefix) || !grants || Array.isArray(grants)) continue;
    if (Object.keys(grants).length)
      result.set(scope.slice(prefix.length), grants);
  }
  return result;
}

/** Grants of the brand shared by its locations (clients, loyalty). */
function sharedGrants(
  permissions: PermissionClaims,
  brandId: string | undefined,
): PermissionGrants | undefined {
  const grants = brandId
    ? permissions[`${PermissionScope.SHARED}:${brandId}`]
    : undefined;
  return grants && !Array.isArray(grants) ? grants : undefined;
}

/**
 * Flags of the given locations: a flag is on when any of them has it. Loyalty is a claim of the
 * brand shared by its locations, so it comes from the shared grants.
 */
function accessFlags(
  grants: PermissionGrants[],
  shared: PermissionGrants | undefined,
): Omit<StaffNotificationAccess, 'master' | 'owner' | 'locationCount'> {
  const any = (permission: Permission) =>
    grants.some((value) => hasGrant(value, permission));
  return {
    bookings: any(Read(Claim.BOOKING))
      ? 'ALL'
      : any(Read(Claim.BOOKING_OWN))
        ? 'OWN'
        : null,
    manageBookings: any(Write(Claim.BOOKING)),
    manageBlocks: any(Write(Claim.CALENDAR_BLOCKS)),
    manageSettings: any(Write(Claim.LOCATION_SETTINGS)),
    inventory: any(Read(Claim.INVENTORY)),
    loyalty: shared ? hasGrant(shared, Read(Claim.LOYALTY)) : false,
    staffSchedule: any(Write(Claim.STAFF)),
    manageTeam:
      any(Write(Claim.ACCESS_STAFF)) ||
      any(Write(Claim.ACCESS_MANAGER)) ||
      any(Write(Claim.ACCESS_OWNER)),
  };
}

function isOwner(
  memberships: readonly { brandId: string; role: BusinessRole }[],
  brandId: string | undefined,
): boolean {
  return memberships.some(
    (row) => row.brandId === brandId && row.role === BusinessRole.OWNER,
  );
}
