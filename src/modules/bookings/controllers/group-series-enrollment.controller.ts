import {
  Body,
  Controller,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiConflictResponse,
  ApiNotFoundResponse,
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
import { GroupSessionsFacade } from '../../group-sessions/group-sessions.facade.js';
import { RequiresLocationFeature } from '../../location/decorators/requires-location-feature.decorator.js';
import { BulkBookingResultDto } from '../dto/bulk-booking-result.dto.js';
import { EnrollInSeriesDto } from '../dto/enroll-in-series.dto.js';
import { SeriesEnrollmentDto } from '../dto/series-enrollment.dto.js';
import { BookingAccessService } from '../services/booking-access.service.js';
import { GroupSeriesEnrollmentService } from '../services/write/group-series-enrollment.service.js';

/** Permanent members of a series: in for every following session, and off the group. */
@ApiTags('Group sessions')
@Controller('locations/:locationId/group-sessions/:sessionId/participants')
export class GroupSeriesEnrollmentController {
  constructor(
    private readonly sessions: GroupSessionsFacade,
    private readonly access: BookingAccessService,
    private readonly enrollment: GroupSeriesEnrollmentService,
  ) {}

  @ApiOperation({
    summary: 'Add a client to a session series',
    description:
      'Books the client for this and every following session of the series. One booking per session that exists, later sessions get theirs as they appear. Sessions without room are listed in skipped. Safe to repeat: nobody is booked twice, a broken off request goes on.',
  })
  @ApiOkResponse({ type: ApiResponse(SeriesEnrollmentDto) })
  @ApiBadRequestResponse({
    description:
      'BOOKING_CLIENT_CONTACTS_REQUIRED without clientId; BOOKING_PARTY_NOT_ALLOWED; GROUP_SERIES_RULE_INVALID: the session is not a part of a series',
  })
  @ApiNotFoundResponse({
    description: 'GROUP_SESSION_NOT_FOUND; BOOKING_CLIENT_NOT_FOUND',
  })
  @ApiConflictResponse({
    description:
      'GROUP_SESSION_FULL { seats, taken, heldForWaitlist }: this session has no room, nothing is created; send allowOverbook to book over the seats everywhere. GROUP_SERIES_MEMBER_EXISTS { partySize }; GROUP_SERIES_ENDED; GROUP_SESSION_CLOSED; LOCATION_FEATURE_DISABLED',
  })
  @RequiresLocationFeature(LocationFeature.GROUPS)
  @Permissions([Write(Claim.BOOKING), Write(Claim.BOOKING_OWN)])
  @Post('series')
  @HttpCode(HttpStatus.OK)
  async enroll(
    @Param('locationId', ParseUUIDPipe) locationId: string,
    @Param('sessionId', ParseUUIDPipe) sessionId: string,
    @Body() dto: EnrollInSeriesDto,
    @TokenPayload() token: TokenPayloadDto,
  ): Promise<BaseResponseDto<SeriesEnrollmentDto>> {
    const session = await this.sessions.forBooking(locationId, sessionId);
    const ownStaffId = await this.access.assertManageSession(token, session);
    return BaseResponseDto.success(
      await this.enrollment.enroll(
        session,
        dto,
        auditActorFromToken(token, locationId),
        ownStaffId,
      ),
    );
  }

  @ApiOperation({
    summary: 'Remove a client from a session series',
    description:
      'Their coming bookings in the series are cancelled from this session on, the client gets one message. Safe to repeat.',
  })
  @ApiOkResponse({ type: ApiResponse(BulkBookingResultDto) })
  @ApiNotFoundResponse({
    description: 'GROUP_SESSION_NOT_FOUND; booking not found',
  })
  @ApiConflictResponse({
    description:
      'BOOKING_NOT_IN_GROUP_SESSION; GROUP_SERIES_MEMBER_LEFT: the client is not in the group',
  })
  @RequiresLocationFeature(LocationFeature.GROUPS)
  @Permissions([Write(Claim.BOOKING), Write(Claim.BOOKING_OWN)])
  @Post(':bookingId/leave-series')
  @HttpCode(HttpStatus.OK)
  async leave(
    @Param('locationId', ParseUUIDPipe) locationId: string,
    @Param('sessionId', ParseUUIDPipe) sessionId: string,
    @Param('bookingId', ParseUUIDPipe) bookingId: string,
    @TokenPayload() token: TokenPayloadDto,
  ): Promise<BaseResponseDto<BulkBookingResultDto>> {
    const session = await this.sessions.forBooking(locationId, sessionId);
    await this.access.assertManageSession(token, session);
    return BaseResponseDto.success(
      await this.enrollment.leave(
        session,
        bookingId,
        auditActorFromToken(token, locationId),
      ),
    );
  }
}
