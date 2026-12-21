import { Controller, Get, Param, ParseUUIDPipe } from '@nestjs/common';
import {
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { ApiResponse } from '../../../shared/dto/api-response.dto.js';
import { BaseResponseDto } from '../../../shared/dto/base-response.dto.js';
import { Claim } from '../../access/enums/claim.enum.js';
import { Read } from '../../access/utils/permission.js';
import { Permissions } from '../../auth/decorators/permissions.decorator.js';
import { TokenPayload } from '../../auth/decorators/token-payload.decorator.js';
import { TokenPayloadDto } from '../../auth/dto/token-payload.dto.js';
import { GroupSessionsFacade } from '../../group-sessions/group-sessions.facade.js';
import { GroupSessionWindowDto } from '../dto/group-session-window.dto.js';
import { BookingAccessService } from '../services/booking-access.service.js';
import { GroupSessionWindowService } from '../services/read/group-session-window.service.js';

@ApiTags('Group sessions')
@Controller('locations/:locationId/group-sessions')
export class GroupSessionWindowController {
  constructor(
    private readonly sessions: GroupSessionsFacade,
    private readonly access: BookingAccessService,
    private readonly windows: GroupSessionWindowService,
  ) {}

  @ApiOperation({
    summary: 'Get a group session with its participants',
    description:
      'With booking.own:read only the sessions the caller leads. Past and cancelled sessions too, also when the location no longer has group sessions.',
  })
  @ApiOkResponse({ type: ApiResponse(GroupSessionWindowDto) })
  @ApiNotFoundResponse({ description: 'GROUP_SESSION_NOT_FOUND' })
  @Permissions([Read(Claim.BOOKING), Read(Claim.BOOKING_OWN)])
  @Get(':sessionId')
  async window(
    @Param('locationId', ParseUUIDPipe) locationId: string,
    @Param('sessionId', ParseUUIDPipe) sessionId: string,
    @TokenPayload() token: TokenPayloadDto,
  ): Promise<BaseResponseDto<GroupSessionWindowDto>> {
    const session = await this.sessions.forBooking(locationId, sessionId);
    await this.access.assertReadSession(token, session);
    return BaseResponseDto.success(
      GroupSessionWindowDto.from(await this.windows.window(session)),
    );
  }
}
