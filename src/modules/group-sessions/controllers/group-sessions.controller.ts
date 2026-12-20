import { Body, Controller, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiConflictResponse,
  ApiCreatedResponse,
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
import { CreateGroupSessionDto } from '../dto/create-group-session.dto.js';
import { CreatedGroupSessionsDto } from '../dto/created-group-sessions.dto.js';
import { GroupSessionCreateService } from '../services/write/group-session-create.service.js';

@ApiTags('Group sessions')
@Controller('locations/:locationId/group-sessions')
export class GroupSessionsController {
  constructor(private readonly creation: GroupSessionCreateService) {}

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
}
