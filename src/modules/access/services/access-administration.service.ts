import {
  ForbiddenException,
  HttpStatus,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { BusinessRole, Prisma } from '@prisma/client';
import { requireTransaction } from '../../../shared/database/transactions/transaction-context.js';
import { PermissionAccess } from '../enums/permission-access.enum.js';
import { Claim } from '../enums/claim.enum.js';
import { Write, hasGrant } from '../utils/permission.js';
import { Permission } from '../interfaces/permission.interface.js';
import { DatabaseService } from '../../../database/database.service.js';
import { ACTIVE_LOCATION_WHERE } from '../../../shared/database/fragments/active-business.where.js';
import { AppException } from '../../../shared/exceptions/app.exception.js';
import { ErrorCode } from '../../../shared/validation/error-codes.enum.js';
import { TokenPayloadDto } from '../../auth/dto/token-payload.dto.js';
import { PermissionCalculator } from '../calculators/permission.calculator.js';
import {
  PERMISSION_REGISTRY,
  REGISTERED_PERMISSIONS,
  isRegisteredPermission,
} from '../constants/permission-registry.js';
import { InvitationGrantDto } from '../dto/invitation-grant.dto.js';
import { PermissionChangeDto } from '../dto/permission-change.dto.js';
import { AccessScope } from '../enums/access-scope.enum.js';
import { PermissionScope } from '../enums/permission-scope.enum.js';
import { PermissionEffect } from '../enums/permission-effect.enum.js';
import { assertPermission, hasPermission } from '../utils/assert-permission.js';
import { hasGlobalPermission } from '../utils/has-global-permission.js';
import { AuditActorRole } from '../../audit/enums/audit-actor-role.enum.js';
import { AuditEntity } from '../../audit/enums/audit-entity.enum.js';
import { DomainEventPublisher } from '../../domain-events/services/domain-event-publisher.service.js';
import { UserService } from '../../user/services/user.service.js';
import { BUSINESS_ROLE_TITLES } from '../constants/business-role-titles.js';
import { InvitationAccepted } from '../events/access.events.js';
import { AccessService } from './access.service.js';
import { AccessInvitationTokenService } from './access-invitation-token.service.js';

@Injectable()
export class AccessAdministrationService {
  constructor(
    private readonly db: DatabaseService,
    private readonly access: AccessService,
    private readonly compute: PermissionCalculator,
    private readonly invitationTokens: AccessInvitationTokenService,
    private readonly publisher: DomainEventPublisher,
    private readonly users: UserService,
  ) {}

  private rolePermission(role: BusinessRole): Permission {
    return {
      OWNER: Write(Claim.ACCESS_OWNER),
      MANAGER: Write(Claim.ACCESS_MANAGER),
      STAFF: Write(Claim.ACCESS_STAFF),
    }[role];
  }

  assertRole(
    actor: TokenPayloadDto,
    brandId: string,
    role: BusinessRole,
    locationId?: string,
  ) {
    assertPermission(
      actor,
      this.rolePermission(role),
      locationId ?? brandId,
      !!locationId,
    );
  }

  async version(brandId: string) {
    const state = await this.db.accessState.findUnique({ where: { brandId } });
    return state?.revision ?? 0;
  }

  async describePolicy(brandId: string, locationId?: string) {
    const version = await this.version(brandId);
    const [brandOverrides, locationOverrides] = await Promise.all([
      this.db.brandPermissionOverride.findMany({ where: { brandId } }),
      locationId
        ? this.db.locationPermissionOverride.findMany({ where: { locationId } })
        : Promise.resolve([]),
    ]);
    const entries = [BusinessRole.MANAGER, BusinessRole.STAFF].flatMap(
      (role) => {
        const defaults = this.compute.rolePermissions(role, []);
        const inherited = this.compute.rolePermissions(role, brandOverrides);
        const effective = this.compute.rolePermissions(
          role,
          brandOverrides,
          locationOverrides,
        );
        return REGISTERED_PERMISSIONS.filter((permission) => {
          const definition = PERMISSION_REGISTRY[permission.claim];
          return (
            definition.actions[permission.access]!.configurable.includes(
              role,
            ) &&
            permission.claim !== Claim.FILE_BRAND &&
            (!locationId ||
              definition.scope === PermissionScope.LOCATION ||
              definition.scope === PermissionScope.BRAND_OR_LOCATION)
          );
        }).map((permission) => {
          const action =
            PERMISSION_REGISTRY[permission.claim].actions[permission.access]!;
          const override = (
            locationId ? locationOverrides : brandOverrides
          ).find(
            (row) =>
              row.role === role &&
              row.claim === permission.claim &&
              row.access === permission.access,
          );
          const defaultAllowed = hasGrant(defaults, permission);
          return {
            role,
            ...permission,
            defaultAllowed,
            inheritedAllowed: locationId
              ? hasGrant(inherited, permission)
              : defaultAllowed,
            override: override?.allowed ?? null,
            allowed: hasGrant(effective, permission),
            configurable: true,
            dependencies: [...action.dependencies],
          };
        });
      },
    );
    return { version, entries };
  }

  async changePolicy(
    actor: TokenPayloadDto,
    brandId: string,
    locationId: string | undefined,
    expectedVersion: number,
    changes: PermissionChangeDto[],
  ) {
    requireTransaction();
    assertPermission(
      actor,
      Write(Claim.ACCESS_POLICY),
      locationId ?? brandId,
      !!locationId,
    );
    this.assertVersion(await this.version(brandId), expectedVersion);
    const seen = new Set<string>();
    for (const change of changes) {
      if (
        !isRegisteredPermission(change) ||
        change.access === PermissionAccess.READ_WRITE ||
        !Object.values(PermissionEffect).includes(change.effect)
      )
        this.invalidPolicy();
      const definition = PERMISSION_REGISTRY[change.claim];
      const action = definition.actions[change.access]!;
      const key = `${change.role}:${change.claim}:${change.access}`;
      if (
        !action.configurable.includes(change.role) ||
        (locationId &&
          definition.scope !== PermissionScope.LOCATION &&
          definition.scope !== PermissionScope.BRAND_OR_LOCATION) ||
        seen.has(key)
      )
        this.invalidPolicy();
      seen.add(key);
    }
    for (const change of changes) {
      if (locationId) {
        const where = {
          locationId_role_claim_access: {
            locationId,
            role: change.role,
            claim: change.claim,
            access: change.access,
          },
        };
        if (change.effect === PermissionEffect.INHERIT)
          await this.db.locationPermissionOverride.deleteMany({
            where: where.locationId_role_claim_access,
          });
        else
          await this.db.locationPermissionOverride.upsert({
            where,
            create: {
              ...where.locationId_role_claim_access,
              allowed: change.effect === PermissionEffect.ALLOW,
            },
            update: { allowed: change.effect === PermissionEffect.ALLOW },
          });
      } else {
        const where = {
          brandId_role_claim_access: {
            brandId,
            role: change.role,
            claim: change.claim,
            access: change.access,
          },
        };
        if (change.effect === PermissionEffect.INHERIT)
          await this.db.brandPermissionOverride.deleteMany({
            where: where.brandId_role_claim_access,
          });
        else
          await this.db.brandPermissionOverride.upsert({
            where,
            create: {
              ...where.brandId_role_claim_access,
              allowed: change.effect === PermissionEffect.ALLOW,
            },
            update: { allowed: change.effect === PermissionEffect.ALLOW },
          });
      }
    }
    await this.access.recordChange(
      brandId,
      actor.sub,
      'POLICY_CHANGED',
      locationId ?? brandId,
      { changes },
      locationId,
    );
  }

  async resetPolicy(
    actor: TokenPayloadDto,
    brandId: string,
    locationId: string | undefined,
    role: BusinessRole,
    expectedVersion: number,
  ) {
    requireTransaction();
    assertPermission(
      actor,
      Write(Claim.ACCESS_POLICY),
      locationId ?? brandId,
      !!locationId,
    );
    if (role !== BusinessRole.MANAGER && role !== BusinessRole.STAFF)
      this.invalidPolicy();
    this.assertVersion(await this.version(brandId), expectedVersion);
    if (locationId)
      await this.db.locationPermissionOverride.deleteMany({
        where: { locationId, role },
      });
    else
      await this.db.brandPermissionOverride.deleteMany({
        where: { brandId, role },
      });
    await this.access.recordChange(
      brandId,
      actor.sub,
      'POLICY_RESET',
      locationId ?? brandId,
      { role },
      locationId,
    );
  }

  async memberships(
    actor: TokenPayloadDto,
    brandId: string,
    locationId?: string,
  ) {
    this.assertCanList(actor, brandId, locationId);
    const localIds = actor.locationMemberships
      .filter(
        (row) =>
          row.brandId === brandId &&
          (!locationId || row.locationId === locationId),
      )
      .map((row) => row.locationId);
    const [brands, locations] = await Promise.all([
      locationId
        ? Promise.resolve([])
        : this.db.brandMembership.findMany({
            where: { brandId },
            orderBy: { id: 'asc' },
          }),
      this.db.locationMembership.findMany({
        where: {
          location: { ...ACTIVE_LOCATION_WHERE, brandId },
          ...(hasGlobalPermission(actor.permissions)
            ? locationId
              ? { locationId }
              : {}
            : { locationId: { in: localIds } }),
        },
        orderBy: { id: 'asc' },
      }),
    ]);
    return [
      ...brands.map((row) => ({
        ...row,
        brandId,
        locationId: null as string | null,
      })),
      ...locations.map((row) => ({ ...row, brandId })),
    ].filter((row) =>
      hasPermission(
        actor,
        this.rolePermission(row.role),
        row.locationId ?? brandId,
        !!row.locationId,
      ),
    );
  }

  async membership(
    brandId: string,
    locationId: string | undefined,
    id: string,
  ) {
    const row = locationId
      ? await this.db.locationMembership.findFirst({
          where: { id, locationId },
        })
      : await this.db.brandMembership.findFirst({ where: { id, brandId } });
    if (!row) throw new NotFoundException('Membership not found');
    return row;
  }

  async changeMembership(
    actor: TokenPayloadDto,
    brandId: string,
    locationId: string | undefined,
    id: string,
    role: BusinessRole | null,
    expectedVersion: number,
  ) {
    requireTransaction();
    this.assertVersion(await this.version(brandId), expectedVersion);
    const row = await this.membership(brandId, locationId, id);
    this.assertRole(actor, brandId, row.role, locationId);
    if (role) this.assertRole(actor, brandId, role, locationId);
    if (
      row.role === BusinessRole.OWNER &&
      role !== BusinessRole.OWNER &&
      row.userId !== actor.sub &&
      !hasGlobalPermission(actor.permissions)
    ) {
      throw new AppException(
        ErrorCode.ACCESS_OWNER_PROTECTED,
        HttpStatus.FORBIDDEN,
      );
    }
    if (!locationId && role === BusinessRole.STAFF) this.invalidGrant();
    if (
      !locationId &&
      row.role === BusinessRole.OWNER &&
      role !== BusinessRole.OWNER &&
      (await this.db.brandMembership.count({
        where: { brandId, role: BusinessRole.OWNER },
      })) <= 1
    ) {
      throw new AppException(ErrorCode.ACCESS_LAST_OWNER, HttpStatus.CONFLICT);
    }
    const result = locationId
      ? role
        ? await this.db.locationMembership.update({
            where: { id },
            data: { role },
          })
        : await this.db.locationMembership.delete({ where: { id } })
      : role
        ? await this.db.brandMembership.update({
            where: { id },
            data: { role },
          })
        : await this.db.brandMembership.delete({ where: { id } });
    await this.access.recordChange(
      brandId,
      actor.sub,
      role ? 'MEMBERSHIP_CHANGED' : 'MEMBERSHIP_REVOKED',
      id,
      { previousRole: row.role, role, userId: row.userId },
      locationId,
    );
    return result;
  }

  async createInvitation(
    actor: TokenPayloadDto,
    brandId: string,
    grants: InvitationGrantDto[],
  ) {
    requireTransaction();
    const scopes = new Set<string>();
    for (const grant of grants) {
      const local = grant.scope === AccessScope.LOCATION;
      if (
        (local && !grant.locationId) ||
        (!local &&
          (grant.locationId ||
            grant.staffId ||
            grant.role === BusinessRole.STAFF)) ||
        (grant.role === BusinessRole.STAFF ? !grant.staffId : !!grant.staffId)
      )
        this.invalidGrant();
      const scopeId = local ? grant.locationId! : brandId;
      if (scopes.has(scopeId)) this.invalidGrant();
      scopes.add(scopeId);
      this.assertRole(actor, brandId, grant.role, grant.locationId);
    }
    const { token, tokenHash, tokenEncrypted } = this.invitationTokens.create();
    const invitation = await this.db.accessInvitation.create({
      data: {
        brandId,
        issuerId: actor.sub,
        tokenHash,
        tokenEncrypted,
        expiresAt: new Date(Date.now() + 7 * 86400000),
        grants: {
          create: grants.map((grant) => ({
            scopeId: grant.locationId ?? brandId,
            locationId: grant.locationId,
            role: grant.role,
            staffId: grant.staffId,
          })),
        },
      },
      include: { grants: true },
    });
    await this.access.recordChange(
      brandId,
      actor.sub,
      'INVITATION_CREATED',
      invitation.id,
      { grants },
    );
    return { invitation, token };
  }

  invitationByToken(token: string) {
    return this.db.accessInvitation.findUnique({
      where: { tokenHash: this.invitationTokens.hash(token) },
      include: { grants: true },
    });
  }

  async invitation(brandId: string, id: string) {
    const row = await this.db.accessInvitation.findFirst({
      where: { id, brandId },
      include: { grants: true },
    });
    if (!row) throw new NotFoundException('Invitation not found');
    return row;
  }

  async invitations(
    actor: TokenPayloadDto,
    brandId: string,
    locationId?: string,
  ) {
    this.assertCanList(actor, brandId, locationId);
    const rows = await this.db.accessInvitation.findMany({
      where: {
        brandId,
        ...(locationId ? { grants: { some: { locationId } } } : {}),
      },
      include: { grants: true },
      orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
    });
    return rows.filter((row) =>
      row.grants.every((grant) =>
        hasPermission(
          actor,
          this.rolePermission(grant.role),
          grant.locationId ?? brandId,
          !!grant.locationId,
        ),
      ),
    );
  }

  assertPending(invitation: {
    revokedAt: Date | null;
    acceptedAt: Date | null;
    expiresAt: Date;
  }) {
    if (
      invitation.revokedAt ||
      invitation.acceptedAt ||
      invitation.expiresAt <= new Date()
    )
      throw new AppException(
        ErrorCode.ACCESS_INVITATION_INVALID,
        HttpStatus.GONE,
      );
  }

  async invitationLink(actor: TokenPayloadDto, brandId: string, id: string) {
    const row = await this.invitation(brandId, id);
    for (const grant of row.grants)
      this.assertRole(
        actor,
        brandId,
        grant.role,
        grant.locationId ?? undefined,
      );
    this.assertPending(row);
    return { invitation: row, token: this.invitationTokens.restore(row) };
  }

  async revokeInvitation(actor: TokenPayloadDto, brandId: string, id: string) {
    requireTransaction();
    const row = await this.invitation(brandId, id);
    for (const grant of row.grants)
      this.assertRole(
        actor,
        brandId,
        grant.role,
        grant.locationId ?? undefined,
      );
    if (row.acceptedAt)
      throw new AppException(
        ErrorCode.ACCESS_INVITATION_INVALID,
        HttpStatus.CONFLICT,
      );
    if (row.revokedAt) return;
    await this.db.accessInvitation.update({
      where: { id },
      data: { revokedAt: new Date() },
    });
    await this.access.recordChange(
      brandId,
      actor.sub,
      'INVITATION_REVOKED',
      id,
      {},
    );
  }

  async grantMembership(
    brandId: string,
    userId: string,
    role: BusinessRole,
    locationId: string | null,
  ) {
    requireTransaction();
    const rank = { OWNER: 3, MANAGER: 2, STAFF: 1 };
    if (locationId) {
      const key = { userId, locationId };
      const existing = await this.db.locationMembership.findUnique({
        where: { userId_locationId: key },
      });
      return this.db.locationMembership.upsert({
        where: { userId_locationId: key },
        create: { ...key, role },
        update: {
          role:
            existing && rank[existing.role] > rank[role] ? existing.role : role,
        },
      });
    }
    if (role === BusinessRole.STAFF) this.invalidGrant();
    const key = { userId, brandId };
    const existing = await this.db.brandMembership.findUnique({
      where: { userId_brandId: key },
    });
    return this.db.brandMembership.upsert({
      where: { userId_brandId: key },
      create: { ...key, role },
      update: {
        role:
          existing && rank[existing.role] > rank[role] ? existing.role : role,
      },
    });
  }

  async markAccepted(brandId: string, id: string, userId: string) {
    requireTransaction();
    const row = await this.db.accessInvitation.update({
      where: { id },
      data: { acceptedAt: new Date(), acceptedById: userId },
      include: { grants: true },
    });
    await this.access.recordChange(
      brandId,
      userId,
      'INVITATION_ACCEPTED',
      id,
      {},
    );
    await this.publishAccepted(brandId, row, userId);
    return row;
  }

  /**
   * `InvitationAccepted` in the accepting transaction: one brand-wide event when the invitation
   * gives brand access (it covers every location), else one per invited location.
   */
  private async publishAccepted(
    brandId: string,
    invitation: Prisma.AccessInvitationGetPayload<{
      include: { grants: true };
    }>,
    userId: string,
  ): Promise<void> {
    const user = await this.users.findById(userId);
    const name =
      [user.firstName, user.lastName].filter(Boolean).join(' ') ||
      user.email ||
      'Пользователь';
    const brandGrant = invitation.grants.find((grant) => !grant.locationId);
    const actor = {
      id: userId,
      name,
      role: invitation.grants.some((grant) => grant.role === BusinessRole.OWNER)
        ? AuditActorRole.OWNER
        : AuditActorRole.STAFF,
    };
    for (const grant of brandGrant ? [brandGrant] : invitation.grants)
      await this.publisher.publish(InvitationAccepted, {
        brandId,
        locationId: grant.locationId,
        actor,
        subject: { type: AuditEntity.ACCESS, id: invitation.id },
        data: {
          invitationId: invitation.id,
          userId,
          invitedByUserId: invitation.issuerId,
          name,
          roleTitle: BUSINESS_ROLE_TITLES[grant.role],
        },
      });
  }

  async replaceOwner(
    brandId: string,
    actorId: string,
    previousUserId: string,
    newUserId: string,
    reason: string,
  ) {
    requireTransaction();
    const previous = await this.db.brandMembership.findUnique({
      where: { userId_brandId: { userId: previousUserId, brandId } },
    });
    if (
      !previous ||
      previous.role !== BusinessRole.OWNER ||
      previousUserId === newUserId
    )
      this.invalidGrant();
    await this.grantMembership(brandId, newUserId, BusinessRole.OWNER, null);
    await this.db.brandMembership.delete({ where: { id: previous.id } });
    await this.access.recordChange(
      brandId,
      actorId,
      'OWNER_REPLACED',
      newUserId,
      { previousUserId, reason },
    );
  }

  private assertVersion(actual: number, expected: number) {
    if (actual !== expected)
      throw new AppException(
        ErrorCode.ACCESS_VERSION_CONFLICT,
        HttpStatus.CONFLICT,
      );
  }

  private assertCanList(
    actor: TokenPayloadDto,
    brandId: string,
    locationId?: string,
  ): void {
    const locationIds = locationId
      ? [locationId]
      : actor.locationMemberships
          .filter((row) => row.brandId === brandId)
          .map((row) => row.locationId);
    const allowed = Object.values(BusinessRole).some((role) => {
      const permission = this.rolePermission(role);
      return (
        (!locationId && hasPermission(actor, permission, brandId)) ||
        locationIds.some((id) => hasPermission(actor, permission, id, true))
      );
    });
    if (!allowed) throw new ForbiddenException('Access denied');
  }

  private invalidPolicy(): never {
    throw new AppException(
      ErrorCode.ACCESS_POLICY_INVALID,
      HttpStatus.BAD_REQUEST,
    );
  }
  private invalidGrant(): never {
    throw new AppException(
      ErrorCode.ACCESS_GRANT_INVALID,
      HttpStatus.BAD_REQUEST,
    );
  }
}
