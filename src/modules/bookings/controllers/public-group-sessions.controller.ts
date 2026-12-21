import {
  Controller,
  Get,
  Header,
  Param,
  ParseUUIDPipe,
  Query,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiForbiddenResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { ApiResponseArray } from '../../../shared/dto/api-response-array.dto.js';
import { BaseResponseDto } from '../../../shared/dto/base-response.dto.js';
import { PublicGroupSessionDateDto } from '../dto/public-group-session-date.dto.js';
import { PublicGroupSessionDaysRequestDto } from '../dto/public-group-session-days-request.dto.js';
import { PublicGroupSessionsDayDto } from '../dto/public-group-sessions-day.dto.js';
import { PublicGroupSessionsRequestDto } from '../dto/public-group-sessions-request.dto.js';
import { PublicGroupSessionsService } from '../services/read/public-group-sessions.service.js';

/** The online schedule of group sessions, next to the public slots (docs/group-sessions-api.md). */
@ApiTags('Group sessions')
@ApiForbiddenResponse({
  description: 'BOOKING_NOT_AVAILABLE: online booking is private',
})
@ApiNotFoundResponse({ description: 'Location not found' })
@Controller('public/locations/:locationId/group-sessions')
export class PublicGroupSessionsController {
  constructor(private readonly sessions: PublicGroupSessionsService) {}

  @ApiOperation({
    summary: 'List group sessions for online booking',
    description:
      'Public. Sessions guests can book on one page of the booking window, by day. Only sessions still open for online booking: after the minimum notice, inside the advance window, with the permanent members already enrolled. Full ones are included with seatsLeft 0. Days without sessions are missing. Pages as in available-slots. Empty when the location holds no group sessions.',
  })
  @ApiOkResponse({ type: ApiResponseArray(PublicGroupSessionsDayDto) })
  @ApiBadRequestResponse({ description: 'VALIDATION_ERROR: the page dates' })
  @Get()
  @Header('Cache-Control', 'no-store')
  async list(
    @Param('locationId', ParseUUIDPipe) locationId: string,
    @Query() dto: PublicGroupSessionsRequestDto,
  ): Promise<BaseResponseDto<PublicGroupSessionsDayDto[]>> {
    const days = await this.sessions.list(locationId, dto);
    return BaseResponseDto.success(
      days.map(PublicGroupSessionsDayDto.fromResult),
    );
  }

  @ApiOperation({
    summary: 'List days with group sessions',
    description:
      'Public. Days of the whole booking window, for the date strip.',
  })
  @ApiOkResponse({ type: ApiResponseArray(PublicGroupSessionDateDto) })
  @Get('days')
  @Header('Cache-Control', 'no-store')
  async days(
    @Param('locationId', ParseUUIDPipe) locationId: string,
    @Query() dto: PublicGroupSessionDaysRequestDto,
  ): Promise<BaseResponseDto<PublicGroupSessionDateDto[]>> {
    return BaseResponseDto.success(await this.sessions.days(locationId, dto));
  }
}
