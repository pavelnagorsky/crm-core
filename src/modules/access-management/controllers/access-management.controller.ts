import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Header,
  Headers,
  HttpCode,
  HttpStatus,
  Param,
  ParseEnumPipe,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import {
  ApiCreatedResponse,
  ApiNoContentResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { BusinessRole } from '@prisma/client';
import { Claim } from '../../access/enums/claim.enum.js';
import { Write } from '../../access/utils/permission.js';
import { ApiResponse } from '../../../shared/dto/api-response.dto.js';
import { BaseResponseDto } from '../../../shared/dto/base-response.dto.js';
import { IdResponseDto } from '../../../shared/dto/id-response.dto.js';
import { AccessInvitationLinkDto } from '../../access/dto/access-invitation-link.dto.js';
import { AccessInvitationResponseDto } from '../../access/dto/access-invitation-response.dto.js';
import { AccessInvitationSearchResponseDto } from '../../access/dto/access-invitation-search-response.dto.js';
import { AccessMembershipResponseDto } from '../../access/dto/access-membership-response.dto.js';
import { AccessMembershipSearchResponseDto } from '../../access/dto/access-membership-search-response.dto.js';
import { AccessPolicyEntryDto } from '../../access/dto/access-policy-entry.dto.js';
import { AccessPolicyResponseDto } from '../../access/dto/access-policy-response.dto.js';
import { AccessMembershipSearchRequestDto } from '../../access/dto/access-membership-search-request.dto.js';
import { AccessSearchRequestDto } from '../../access/dto/access-search-request.dto.js';
import { ChangeMembershipDto } from '../../access/dto/change-membership.dto.js';
import { CreateAccessInvitationDto } from '../../access/dto/create-access-invitation.dto.js';
import { InvitationPreviewDto } from '../../access/dto/invitation-preview.dto.js';
import { InvitationTokenDto } from '../../access/dto/invitation-token.dto.js';
import { ReplaceOwnerDto } from '../../access/dto/replace-owner.dto.js';
import { SendAccessInvitationDto } from '../../access/dto/send-access-invitation.dto.js';
import { UpdatePolicyDto } from '../../access/dto/update-policy.dto.js';
import { UserAccessResponseDto } from '../../access/dto/user-access-response.dto.js';
import { AccessAdministrationService } from '../../access/services/access-administration.service.js';
import { Auth } from '../../auth/decorators/auth.decorator.js';
import { Permissions } from '../../auth/decorators/permissions.decorator.js';
import { TokenPayload } from '../../auth/decorators/token-payload.decorator.js';
import { TokenPayloadDto } from '../../auth/dto/token-payload.dto.js';
import { StaffService } from '../../staff/services/staff.service.js';
import { UserService } from '../../user/services/user.service.js';
import { LocationService } from '../../location/services/location.service.js';
import { AccessManagementFacade } from '../access-management.facade.js';
import { StrictRateLimit } from '../../../shared/decorators/strict-rate-limit.decorator.js';

@ApiTags('Access')
@Controller()
export class AccessManagementController {
  constructor(
    private readonly management: AccessManagementFacade,
    private readonly administration: AccessAdministrationService,
    private readonly staff: StaffService,
    private readonly users: UserService,
    private readonly locations: LocationService,
  ) {}

  @ApiOperation({ summary: 'Get the access of the current user' })
  @Auth()
  @Get('users/me/access')
  @ApiOkResponse({ type: ApiResponse(UserAccessResponseDto) })
  async me(
    @TokenPayload() token: TokenPayloadDto,
  ): Promise<BaseResponseDto<UserAccessResponseDto>> {
    const [profiles, features] = await Promise.all([
      this.staff.accessProfilesForUser(token.sub),
      this.locations.findFeatures(
        token.locationMemberships.map((row) => row.locationId),
      ),
    ]);
    return BaseResponseDto.success(
      UserAccessResponseDto.fromToken(token, profiles, features),
    );
  }

  @ApiOperation({
    summary: 'Get the access policy',
    description:
      'Permissions of the MANAGER and STAFF roles in the brand or the location: the default, the inherited and the effective value of each, with the access version.',
  })
  @Permissions(Write(Claim.ACCESS_POLICY))
  @Get([
    'brands/:brandId/access/policies',
    'locations/:locationId/access/policies',
  ])
  @ApiOkResponse({ type: ApiResponse(AccessPolicyResponseDto) })
  async policies(
    @Param('brandId') brand?: string,
    @Param('locationId') location?: string,
  ): Promise<BaseResponseDto<AccessPolicyResponseDto>> {
    const scope = await this.management.scope(brand, location);
    return BaseResponseDto.success(
      await this.policyResponse(scope.brandId, scope.locationId),
    );
  }

  @ApiOperation({
    summary: 'Update the access policy',
    description:
      'Changes permissions of the roles in the brand or the location. expectedVersion is the access version; a stale one is 409 ACCESS_VERSION_CONFLICT.',
  })
  @Auth()
  @Patch([
    'brands/:brandId/access/policies',
    'locations/:locationId/access/policies',
  ])
  @ApiOkResponse({ type: ApiResponse(AccessPolicyResponseDto) })
  async updatePolicy(
    @TokenPayload() token: TokenPayloadDto,
    @Body() dto: UpdatePolicyDto,
    @Param('brandId') brand?: string,
    @Param('locationId') location?: string,
  ): Promise<BaseResponseDto<AccessPolicyResponseDto>> {
    const scope = await this.management.scope(brand, location);
    await this.management.updatePolicy(
      token,
      scope.brandId,
      scope.locationId,
      dto,
    );
    return BaseResponseDto.success(
      await this.policyResponse(scope.brandId, scope.locationId),
    );
  }

  @ApiOperation({
    summary: 'Reset the access policy of a role',
    description:
      'Deletes the permission overrides of MANAGER or STAFF in the brand or the location. The If-Match header carries the access version; a stale one is 409 ACCESS_VERSION_CONFLICT.',
  })
  @Auth()
  @Delete([
    'brands/:brandId/access/policies/:role/overrides',
    'locations/:locationId/access/policies/:role/overrides',
  ])
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiNoContentResponse()
  async resetPolicy(
    @TokenPayload() token: TokenPayloadDto,
    @Param('role', new ParseEnumPipe(BusinessRole)) role: BusinessRole,
    @Headers('if-match') version: string,
    @Param('brandId') brand?: string,
    @Param('locationId') location?: string,
  ): Promise<void> {
    const scope = await this.management.scope(brand, location);
    await this.management.resetPolicy(
      token,
      scope.brandId,
      scope.locationId,
      role,
      this.version(version),
    );
  }

  @ApiOperation({
    summary: 'List access memberships',
    description:
      'Users with access to the brand or the location, with the access version. isExport=true returns all rows at once.',
  })
  @Auth()
  @Get([
    'brands/:brandId/access/memberships',
    'locations/:locationId/access/memberships',
  ])
  @ApiOkResponse({ type: ApiResponse(AccessMembershipSearchResponseDto) })
  async members(
    @TokenPayload() token: TokenPayloadDto,
    @Query() dto: AccessMembershipSearchRequestDto,
    @Param('brandId') brand?: string,
    @Param('locationId') location?: string,
  ): Promise<BaseResponseDto<AccessMembershipSearchResponseDto>> {
    const scope = await this.management.scope(brand, location);
    const version = await this.administration.version(scope.brandId);
    const rows = await this.management.members(
      token,
      scope.brandId,
      scope.locationId,
    );
    // Pickers load every row at once.
    const page = dto.isExport ? rows : this.page(rows, dto);
    const users = await this.users.findAccessParticipants(
      page.map((row) => row.userId),
    );
    const usersById = new Map(users.map((user) => [user.id, user]));
    return BaseResponseDto.success(
      new AccessMembershipSearchResponseDto(
        page.map((row) =>
          AccessMembershipResponseDto.fromEntity(
            row,
            usersById.get(row.userId),
          ),
        ),
        dto.page,
        // All rows make one page.
        dto.isExport ? Math.max(rows.length, 1) : dto.pageSize,
        rows.length,
        version,
      ),
    );
  }

  @ApiOperation({
    summary: 'Change the role of a member',
    description:
      'The STAFF role is given only in a location and needs staffId, the staff card to link. expectedVersion is the access version; a stale one is 409 ACCESS_VERSION_CONFLICT.',
  })
  @Auth()
  @Patch([
    'brands/:brandId/access/memberships/:membershipId',
    'locations/:locationId/access/memberships/:membershipId',
  ])
  @ApiOkResponse({ type: ApiResponse(IdResponseDto) })
  async changeMember(
    @TokenPayload() token: TokenPayloadDto,
    @Body() dto: ChangeMembershipDto,
    @Param('membershipId', ParseUUIDPipe) id: string,
    @Param('brandId') brand?: string,
    @Param('locationId') location?: string,
  ): Promise<BaseResponseDto<IdResponseDto>> {
    const scope = await this.management.scope(brand, location);
    const row = await this.management.changeMember(
      token,
      scope.brandId,
      scope.locationId,
      id,
      dto,
      dto.expectedVersion,
    );
    return BaseResponseDto.success({ id: row.id });
  }

  @ApiOperation({
    summary: 'Revoke the access of a member',
    description:
      'In a location the staff card is also unlinked from the user. The If-Match header carries the access version; a stale one is 409 ACCESS_VERSION_CONFLICT.',
  })
  @Auth()
  @Delete([
    'brands/:brandId/access/memberships/:membershipId',
    'locations/:locationId/access/memberships/:membershipId',
  ])
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiNoContentResponse()
  async revokeMember(
    @TokenPayload() token: TokenPayloadDto,
    @Param('membershipId', ParseUUIDPipe) id: string,
    @Headers('if-match') version: string,
    @Param('brandId') brand?: string,
    @Param('locationId') location?: string,
  ): Promise<void> {
    const scope = await this.management.scope(brand, location);
    await this.management.changeMember(
      token,
      scope.brandId,
      scope.locationId,
      id,
      null,
      this.version(version),
    );
  }

  @ApiOperation({
    summary: 'Create an access invitation',
    description:
      'Returns the link of the invitation; it is valid for 7 days. Each brand or location may have one grant; a STAFF grant needs locationId and staffId.',
  })
  @Auth()
  @Post('brands/:brandId/access/invitations')
  @ApiCreatedResponse({ type: ApiResponse(AccessInvitationLinkDto) })
  async createInvitation(
    @TokenPayload() token: TokenPayloadDto,
    @Param('brandId', ParseUUIDPipe) brandId: string,
    @Body() dto: CreateAccessInvitationDto,
  ): Promise<BaseResponseDto<AccessInvitationLinkDto>> {
    return BaseResponseDto.success(
      this.invitationLinkResponse(
        await this.management.createInvitation(token, brandId, dto),
      ),
    );
  }

  @ApiOperation({ summary: 'List access invitations' })
  @Auth()
  @Get('brands/:brandId/access/invitations')
  @ApiOkResponse({ type: ApiResponse(AccessInvitationSearchResponseDto) })
  async invitations(
    @TokenPayload() token: TokenPayloadDto,
    @Param('brandId', ParseUUIDPipe) brandId: string,
    @Query() dto: AccessSearchRequestDto,
  ): Promise<BaseResponseDto<AccessInvitationSearchResponseDto>> {
    const rows = await this.management.invitations(
      token,
      brandId,
      dto.locationId,
    );
    return BaseResponseDto.success(
      new AccessInvitationSearchResponseDto(
        this.page(rows, dto).map(AccessInvitationResponseDto.fromEntity),
        dto.page,
        dto.pageSize,
        rows.length,
      ),
    );
  }

  @ApiOperation({ summary: 'Get the link of an access invitation' })
  @Auth()
  @Get('brands/:brandId/access/invitations/:invitationId/link')
  @Header('Cache-Control', 'no-store')
  @ApiOkResponse({ type: ApiResponse(AccessInvitationLinkDto) })
  async invitationLink(
    @TokenPayload() token: TokenPayloadDto,
    @Param('brandId', ParseUUIDPipe) brandId: string,
    @Param('invitationId', ParseUUIDPipe) id: string,
  ): Promise<BaseResponseDto<AccessInvitationLinkDto>> {
    return BaseResponseDto.success(
      this.invitationLinkResponse(
        await this.management.invitationLink(token, brandId, id),
      ),
    );
  }

  @ApiOperation({ summary: 'Send an access invitation by email' })
  @Auth()
  @Post('brands/:brandId/access/invitations/:invitationId/send-email')
  @HttpCode(HttpStatus.OK)
  @ApiOkResponse({ type: ApiResponse(IdResponseDto) })
  async sendInvitationEmail(
    @TokenPayload() token: TokenPayloadDto,
    @Param('brandId', ParseUUIDPipe) brandId: string,
    @Param('invitationId', ParseUUIDPipe) id: string,
    @Body() dto: SendAccessInvitationDto,
  ): Promise<BaseResponseDto<IdResponseDto>> {
    await this.management.sendInvitationEmail(token, brandId, id, dto.email);
    return BaseResponseDto.success({ id });
  }

  @ApiOperation({ summary: 'Revoke an access invitation' })
  @Auth()
  @Delete('brands/:brandId/access/invitations/:invitationId')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiNoContentResponse()
  async revokeInvitation(
    @TokenPayload() token: TokenPayloadDto,
    @Param('brandId', ParseUUIDPipe) brandId: string,
    @Param('invitationId', ParseUUIDPipe) id: string,
  ): Promise<void> {
    await this.management.revoke(token, brandId, id);
  }

  @ApiOperation({
    summary: 'Preview an access invitation',
    description:
      'By the token of its link, without signing in: the brand, the roles and the expiry date. ACCESS_INVITATION_INVALID: 404 for an unknown token, 410 for a revoked, accepted or expired invitation.',
  })
  @StrictRateLimit()
  @Post('access/invitations/preview')
  @HttpCode(HttpStatus.OK)
  @ApiOkResponse({ type: ApiResponse(InvitationPreviewDto) })
  async preview(
    @Body() dto: InvitationTokenDto,
  ): Promise<BaseResponseDto<InvitationPreviewDto>> {
    return BaseResponseDto.success(
      Object.assign(
        new InvitationPreviewDto(),
        await this.management.preview(dto.token),
      ),
    );
  }

  @ApiOperation({
    summary: 'Accept an access invitation',
    description:
      'Gives the current user the roles of the invitation. A repeat by the same user changes nothing.',
  })
  @Auth()
  @StrictRateLimit()
  @Post('access/invitations/accept')
  @HttpCode(HttpStatus.OK)
  @ApiOkResponse({ type: ApiResponse(AccessInvitationResponseDto) })
  async accept(
    @TokenPayload() token: TokenPayloadDto,
    @Body() dto: InvitationTokenDto,
  ): Promise<BaseResponseDto<AccessInvitationResponseDto>> {
    return BaseResponseDto.success(
      AccessInvitationResponseDto.fromEntity(
        await this.management.accept(token, dto.token),
      ),
    );
  }

  @ApiOperation({
    summary: 'Replace the owner of a brand',
    description:
      'Platform administrators only. The new user becomes the owner, the previous one loses the brand membership.',
  })
  @Auth()
  @Post('admin/brands/:brandId/owner-replacement')
  @ApiCreatedResponse({ type: ApiResponse(IdResponseDto) })
  async replaceOwner(
    @TokenPayload() token: TokenPayloadDto,
    @Param('brandId', ParseUUIDPipe) brandId: string,
    @Body() dto: ReplaceOwnerDto,
  ): Promise<BaseResponseDto<IdResponseDto>> {
    await this.management.replaceOwner(
      token,
      brandId,
      dto.previousUserId,
      dto.newUserId,
      dto.reason,
    );
    return BaseResponseDto.success({ id: brandId });
  }

  private async policyResponse(brandId: string, locationId?: string) {
    const policy = await this.administration.describePolicy(
      brandId,
      locationId,
    );
    return Object.assign(new AccessPolicyResponseDto(), {
      version: policy.version,
      entries: policy.entries.map((row) =>
        Object.assign(new AccessPolicyEntryDto(), row),
      ),
    });
  }
  private invitationLinkResponse(
    result: Awaited<ReturnType<AccessManagementFacade['createInvitation']>>,
  ) {
    return Object.assign(new AccessInvitationLinkDto(), {
      invitation: AccessInvitationResponseDto.fromEntity(result.invitation),
      token: result.token,
      url: this.management.link(result.token),
    });
  }
  private version(value: string) {
    const numeric = Number(value?.replaceAll('"', ''));
    if (!value || !Number.isSafeInteger(numeric) || numeric < 0)
      throw new BadRequestException('If-Match must contain the access version');
    return numeric;
  }
  private page<T>(rows: T[], dto: AccessSearchRequestDto): T[] {
    return rows.slice((dto.page - 1) * dto.pageSize, dto.page * dto.pageSize);
  }
}
