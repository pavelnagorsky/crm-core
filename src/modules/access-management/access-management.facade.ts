import {
  ForbiddenException,
  HttpStatus,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { BusinessRole, UserRole } from '@prisma/client';
import { IFrontendConfig } from '../../config/interfaces/frontend-config.interface.js';
import { DatabaseService } from '../../database/database.service.js';
import { AppException } from '../../shared/exceptions/app.exception.js';
import { ErrorCode } from '../../shared/validation/error-codes.enum.js';
import { ChangeMembershipDto } from '../access/dto/change-membership.dto.js';
import { CreateAccessInvitationDto } from '../access/dto/create-access-invitation.dto.js';
import { UpdatePolicyDto } from '../access/dto/update-policy.dto.js';
import { AccessService } from '../access/services/access.service.js';
import { AccessAdministrationService } from '../access/services/access-administration.service.js';
import { hasGlobalPermission } from '../access/utils/has-global-permission.js';
import { TokenPayloadDto } from '../auth/dto/token-payload.dto.js';
import { AuthService } from '../auth/services/auth.service.js';
import { BrandService } from '../brand/services/brand.service.js';
import { LocationService } from '../location/services/location.service.js';
import { AccessInvitationNotification } from '../notifications/messages/access-invitation.notification.js';
import { NotificationsService } from '../notifications/services/notifications.service.js';
import { StaffService } from '../staff/services/staff.service.js';
import { UserService } from '../user/services/user.service.js';
import { AccessChangeOptions } from './interfaces/access-change-options.interface.js';

@Injectable()
export class AccessManagementFacade {
  constructor(
    private readonly db: DatabaseService,
    private readonly access: AccessService,
    private readonly administration: AccessAdministrationService,
    private readonly auth: AuthService,
    private readonly staff: StaffService,
    private readonly locations: LocationService,
    private readonly brands: BrandService,
    private readonly users: UserService,
    private readonly config: ConfigService,
    private readonly notifications: NotificationsService,
  ) {}

  async scope(brandId?: string, locationId?: string) {
    if (locationId) {
      const location = await this.locations.findById(locationId);
      if (brandId && brandId !== location.brandId)
        throw new NotFoundException('Location not found');
      return { brandId: location.brandId, locationId };
    }
    if (!brandId) throw new NotFoundException('Brand not found');
    await this.brands.findById(brandId);
    return { brandId, locationId: undefined };
  }

  private async withAccessLock<T>(
    token: TokenPayloadDto,
    brandId: string,
    operation: (token: TokenPayloadDto) => Promise<T>,
    options: AccessChangeOptions = {},
  ): Promise<T> {
    const result = await this.db.$transaction(
      async () => {
        if (!(await this.brands.acquireActiveOperationLock(brandId)))
          throw new NotFoundException('Brand not found');
        await this.access.lockBrand(brandId);
        const current = await this.auth.resolveTokenPayload(token.sub);
        return operation(current);
      },
      { timeout: 15000 },
    );
    if (options.invalidateBrand) await this.access.invalidateBrand(brandId);
    if (options.affectedUserIds?.length)
      await this.access.invalidateUsers(options.affectedUserIds);
    return result;
  }

  updatePolicy(
    token: TokenPayloadDto,
    brandId: string,
    locationId: string | undefined,
    dto: UpdatePolicyDto,
  ) {
    return this.withAccessLock(
      token,
      brandId,
      (actor) =>
        this.administration.changePolicy(
          actor,
          brandId,
          locationId,
          dto.expectedVersion,
          dto.changes,
        ),
      { invalidateBrand: true },
    );
  }

  resetPolicy(
    token: TokenPayloadDto,
    brandId: string,
    locationId: string | undefined,
    role: BusinessRole,
    version: number,
  ) {
    return this.withAccessLock(
      token,
      brandId,
      (actor) =>
        this.administration.resetPolicy(
          actor,
          brandId,
          locationId,
          role,
          version,
        ),
      { invalidateBrand: true },
    );
  }

  members(token: TokenPayloadDto, brandId: string, locationId?: string) {
    return this.administration.memberships(token, brandId, locationId);
  }

  async changeMember(
    token: TokenPayloadDto,
    brandId: string,
    locationId: string | undefined,
    id: string,
    dto: ChangeMembershipDto | null,
    version: number,
  ) {
    const affected: string[] = [];
    return this.withAccessLock(
      token,
      brandId,
      async (actor) => {
        const membership = await this.administration.membership(
          brandId,
          locationId,
          id,
        );
        await this.protectAdmin(actor.sub, membership.userId);
        affected.push(membership.userId);
        const result = await this.administration.changeMembership(
          actor,
          brandId,
          locationId,
          id,
          dto?.role ?? null,
          version,
        );
        if (dto?.role === BusinessRole.STAFF) {
          if (!locationId || !dto.staffId)
            throw new AppException(
              ErrorCode.ACCESS_GRANT_INVALID,
              HttpStatus.BAD_REQUEST,
            );
          await this.staff.bindAccessProfile(
            locationId,
            dto.staffId,
            membership.userId,
          );
        }
        if (!dto && locationId)
          await this.staff.releaseAccessProfile(locationId, membership.userId);
        return result;
      },
      { affectedUserIds: affected },
    );
  }

  async createInvitation(
    token: TokenPayloadDto,
    brandId: string,
    dto: CreateAccessInvitationDto,
  ) {
    return this.withAccessLock(token, brandId, async (actor) => {
      for (const grant of dto.grants) {
        if (grant.locationId) {
          const location = await this.locations.findById(grant.locationId);
          if (location.brandId !== brandId)
            throw new AppException(
              ErrorCode.ACCESS_GRANT_INVALID,
              HttpStatus.BAD_REQUEST,
            );
        }
        if (grant.staffId && grant.locationId)
          await this.staff.resolveInvitationProfile(
            grant.locationId,
            grant.staffId,
          );
      }
      return this.administration.createInvitation(actor, brandId, dto.grants);
    });
  }

  invitations(token: TokenPayloadDto, brandId: string, locationId?: string) {
    return this.administration.invitations(token, brandId, locationId);
  }

  invitationLink(token: TokenPayloadDto, brandId: string, id: string) {
    return this.withAccessLock(token, brandId, (actor) =>
      this.administration.invitationLink(actor, brandId, id),
    );
  }

  async sendInvitationEmail(
    token: TokenPayloadDto,
    brandId: string,
    id: string,
    email: string,
  ): Promise<void> {
    const result = await this.invitationLink(token, brandId, id);
    const brand = await this.brands.findById(brandId);
    await this.notifications.sendEmail(
      new AccessInvitationNotification(
        email,
        this.link(result.token),
        brand.name,
        brand.logoFile?.url ?? null,
        result.invitation.expiresAt,
      ),
    );
  }

  revoke(token: TokenPayloadDto, brandId: string, id: string) {
    return this.withAccessLock(token, brandId, (actor) =>
      this.administration.revokeInvitation(actor, brandId, id),
    );
  }

  async preview(rawToken: string) {
    const invitation = await this.administration.invitationByToken(rawToken);
    if (!invitation)
      throw new AppException(
        ErrorCode.ACCESS_INVITATION_INVALID,
        HttpStatus.NOT_FOUND,
      );
    this.administration.assertPending(invitation);
    const brand = await this.brands.findById(invitation.brandId);
    const issuer = await this.auth.resolveTokenPayload(invitation.issuerId);
    const grants = [];
    for (const grant of invitation.grants) {
      this.administration.assertRole(
        issuer,
        invitation.brandId,
        grant.role,
        grant.locationId ?? undefined,
      );
      const location = grant.locationId
        ? await this.locations.findById(grant.locationId)
        : null;
      grants.push({ role: grant.role, locationName: location?.name ?? null });
    }
    return { brandName: brand.name, expiresAt: invitation.expiresAt, grants };
  }

  async accept(token: TokenPayloadDto, rawToken: string) {
    const found = await this.administration.invitationByToken(rawToken);
    if (!found)
      throw new AppException(
        ErrorCode.ACCESS_INVITATION_INVALID,
        HttpStatus.NOT_FOUND,
      );
    const affectedUserIds: string[] = [];
    return this.withAccessLock(
      token,
      found.brandId,
      async (actor) => {
        const invitation =
          await this.administration.invitationByToken(rawToken);
        if (!invitation)
          throw new AppException(
            ErrorCode.ACCESS_INVITATION_INVALID,
            HttpStatus.NOT_FOUND,
          );
        if (invitation.acceptedById === actor.sub) return invitation;
        this.administration.assertPending(invitation);
        const issuer = await this.auth.resolveTokenPayload(invitation.issuerId);
        await this.protectAdmin(issuer.sub, actor.sub);
        for (const grant of invitation.grants) {
          this.administration.assertRole(
            issuer,
            invitation.brandId,
            grant.role,
            grant.locationId ?? undefined,
          );
          if (grant.locationId) {
            const location = await this.locations.findById(grant.locationId);
            if (location.brandId !== invitation.brandId)
              throw new AppException(
                ErrorCode.ACCESS_GRANT_INVALID,
                HttpStatus.CONFLICT,
              );
          }
          if (grant.role === BusinessRole.STAFF) {
            if (!grant.locationId || !grant.staffId)
              throw new AppException(
                ErrorCode.ACCESS_GRANT_INVALID,
                HttpStatus.CONFLICT,
              );
            await this.staff.bindAccessProfile(
              grant.locationId,
              grant.staffId,
              actor.sub,
            );
          }
          await this.administration.grantMembership(
            invitation.brandId,
            actor.sub,
            grant.role,
            grant.locationId,
          );
        }
        const accepted = await this.administration.markAccepted(
          invitation.brandId,
          invitation.id,
          actor.sub,
        );
        affectedUserIds.push(actor.sub);
        return accepted;
      },
      { affectedUserIds },
    );
  }

  async replaceOwner(
    token: TokenPayloadDto,
    brandId: string,
    previousUserId: string,
    newUserId: string,
    reason: string,
  ) {
    return this.withAccessLock(
      token,
      brandId,
      async (actor) => {
        if (!hasGlobalPermission(actor.permissions))
          throw new ForbiddenException();
        await this.protectAdmin(actor.sub, previousUserId);
        await this.protectAdmin(actor.sub, newUserId);
        await this.users.findById(newUserId);
        await this.administration.replaceOwner(
          brandId,
          actor.sub,
          previousUserId,
          newUserId,
          reason,
        );
      },
      { affectedUserIds: [previousUserId, newUserId] },
    );
  }

  link(token: string) {
    return `${this.config.get<IFrontendConfig>('frontend')!.domain}/invitation#token=${token}`;
  }

  private async protectAdmin(actorId: string, targetId: string) {
    const target = await this.users.findById(targetId);
    if (target.role === UserRole.ADMIN && target.id !== actorId)
      throw new ForbiddenException(
        'Platform administrators cannot be managed through business access',
      );
  }
}
