import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
  Query,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { LocationFeature } from '@prisma/client';
import { ApiResponse } from '../../../shared/dto/api-response.dto.js';
import { BaseResponseDto } from '../../../shared/dto/base-response.dto.js';
import { Claim } from '../../access/enums/claim.enum.js';
import { Write } from '../../access/utils/permission.js';
import { auditActorFromToken } from '../../audit/utils/audit-actor-from-token.js';
import { Permissions } from '../../auth/decorators/permissions.decorator.js';
import { TokenPayload } from '../../auth/decorators/token-payload.decorator.js';
import { TokenPayloadDto } from '../../auth/dto/token-payload.dto.js';
import { RequiresLocationFeature } from '../../location/decorators/requires-location-feature.decorator.js';
import { CancelGroupSessionDto } from '../dto/cancel-group-session.dto.js';
import { ChangedGroupSessionsDto } from '../dto/changed-group-sessions.dto.js';
import { CreateGroupSessionDto } from '../dto/create-group-session.dto.js';
import { CreatedGroupSessionsDto } from '../dto/created-group-sessions.dto.js';
import { GroupSessionChangePreviewDto } from '../dto/group-session-change-preview.dto.js';
import { GroupSessionChangeDto } from '../dto/group-session-change.dto.js';
import { UpdateGroupSessionDto } from '../dto/update-group-session.dto.js';
import { GroupSessionPreviewService } from '../services/read/group-session-preview.service.js';
import { GroupSessionCancelService } from '../services/write/group-session-cancel.service.js';
import { GroupSessionCreateService } from '../services/write/group-session-create.service.js';
import { GroupSessionUpdateService } from '../services/write/group-session-update.service.js';

@ApiTags('Group sessions')
@Controller('locations/:locationId/group-sessions')
export class GroupSessionsController {
  constructor(
    private readonly creation: GroupSessionCreateService,
    private readonly updates: GroupSessionUpdateService,
    private readonly cancellation: GroupSessionCancelService,
    private readonly previews: GroupSessionPreviewService,
  ) {}

  @ApiOperation({
    summary: 'Create a group session or a weekly series',
    description:
      'With `repeat` the sessions of the next 12 weeks are created at once, later ones appear every night. Days when the location is closed are skipped.',
  })
  @ApiCreatedResponse({ type: ApiResponse(CreatedGroupSessionsDto) })
  @ApiBadRequestResponse({
    description:
      'GROUP_SESSION_SERVICE_NOT_GROUP, GROUP_SESSION_STAFF_NO_SERVICE, GROUP_SERIES_RULE_INVALID',
  })
  @ApiConflictResponse({
    description:
      'GROUP_SESSION_STAFF_BUSY with `conflicts: [{ date, startAt, reason, label }]`; GROUP_SESSION_LOCATION_CLOSED; LOCATION_FEATURE_DISABLED',
  })
  @RequiresLocationFeature(LocationFeature.GROUPS)
  @Permissions(Write(Claim.GROUP_SESSION))
  @Post()
  async create(
    @Param('locationId', ParseUUIDPipe) locationId: string,
    @Body() dto: CreateGroupSessionDto,
    @TokenPayload() token: TokenPayloadDto,
  ): Promise<BaseResponseDto<CreatedGroupSessionsDto>> {
    return BaseResponseDto.success(
      CreatedGroupSessionsDto.from(
        await this.creation.create(
          locationId,
          dto,
          auditActorFromToken(token, locationId),
        ),
      ),
    );
  }

  @ApiOperation({
    summary: 'Preview a group session change',
    description:
      'What an edit or a cancellation of a session will touch. For a cancellation send only `scope`. Sessions, bookings and busy dates of the staff member at the new time.',
  })
  @ApiOkResponse({ type: ApiResponse(GroupSessionChangePreviewDto) })
  @ApiConflictResponse({
    description: 'GROUP_SESSION_CLOSED, GROUP_SERIES_ENDED',
  })
  @RequiresLocationFeature(LocationFeature.GROUPS)
  @Permissions(Write(Claim.GROUP_SESSION))
  @Get(':sessionId/change-preview')
  async changePreview(
    @Param('locationId', ParseUUIDPipe) locationId: string,
    @Param('sessionId', ParseUUIDPipe) sessionId: string,
    @Query() query: GroupSessionChangeDto,
  ): Promise<BaseResponseDto<GroupSessionChangePreviewDto>> {
    return BaseResponseDto.success(
      GroupSessionChangePreviewDto.from(
        await this.previews.preview(locationId, sessionId, query.toChange()),
      ),
    );
  }

  @ApiOperation({
    summary: 'Update a group session',
    description:
      'Edits the session, or it and the later ones of its series. Bookings of the participants follow the session in the background; their price stays.',
  })
  @ApiOkResponse({ type: ApiResponse(ChangedGroupSessionsDto) })
  @ApiBadRequestResponse({
    description:
      'GROUP_SESSION_STAFF_NO_SERVICE; GROUP_SERIES_RULE_INVALID: no days left, or weekdays and the last day without FOLLOWING',
  })
  @ApiConflictResponse({
    description:
      'GROUP_SESSION_CONCURRENT_UPDATE, GROUP_SESSION_CLOSED, GROUP_SERIES_ENDED, GROUP_SESSION_STAFF_BUSY with `conflicts`, GROUP_SESSION_SEATS_BELOW_TAKEN with `{ taken, startAt }`',
  })
  @RequiresLocationFeature(LocationFeature.GROUPS)
  @Permissions(Write(Claim.GROUP_SESSION))
  @Put(':sessionId')
  async update(
    @Param('locationId', ParseUUIDPipe) locationId: string,
    @Param('sessionId', ParseUUIDPipe) sessionId: string,
    @Body() dto: UpdateGroupSessionDto,
    @TokenPayload() token: TokenPayloadDto,
  ): Promise<BaseResponseDto<ChangedGroupSessionsDto>> {
    return BaseResponseDto.success(
      await this.updates.update(
        locationId,
        sessionId,
        dto.toChange(),
        dto.expectedVersion,
        auditActorFromToken(token, locationId),
      ),
    );
  }

  @ApiOperation({
    summary: 'Cancel a group session',
    description:
      'Cancels the session, or it and the later ones of its series. The bookings are cancelled in the background and the clients get one message. FOLLOWING ends the series. A cancelled session is never restored.',
  })
  @ApiOkResponse({ type: ApiResponse(ChangedGroupSessionsDto) })
  @ApiConflictResponse({
    description: 'GROUP_SESSION_CONCURRENT_UPDATE, GROUP_SESSION_CLOSED',
  })
  @RequiresLocationFeature(LocationFeature.GROUPS)
  @Permissions(Write(Claim.GROUP_SESSION))
  @HttpCode(HttpStatus.OK)
  @Post(':sessionId/cancel')
  async cancel(
    @Param('locationId', ParseUUIDPipe) locationId: string,
    @Param('sessionId', ParseUUIDPipe) sessionId: string,
    @Body() dto: CancelGroupSessionDto,
    @TokenPayload() token: TokenPayloadDto,
  ): Promise<BaseResponseDto<ChangedGroupSessionsDto>> {
    const cancelled = await this.cancellation.cancel(
      locationId,
      sessionId,
      dto,
      auditActorFromToken(token, locationId),
    );
    return BaseResponseDto.success({ updated: 0, cancelled, created: 0 });
  }
}
