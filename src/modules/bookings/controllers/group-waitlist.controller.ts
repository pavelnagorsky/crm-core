import {
  Body,
  Controller,
  Delete,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
} from '@nestjs/common';
import {
  ApiConflictResponse,
  ApiNoContentResponse,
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
import { ClientNotificationsFacade } from '../../client-notifications/client-notifications.facade.js';
import { BookingsFacade } from '../bookings.facade.js';
import { BookingWriteResponseDto } from '../dto/booking-write-response.dto.js';
import { EnrollWaitlistEntryDto } from '../dto/enroll-waitlist-entry.dto.js';
import { BookingAccessService } from '../services/booking-access.service.js';
import { WaitlistEnrollmentService } from '../services/write/waitlist-enrollment.service.js';

@ApiTags('Group sessions')
@Controller('locations/:locationId/group-sessions/:sessionId/waitlist')
export class GroupWaitlistController {
  constructor(
    private readonly sessions: GroupSessionsFacade,
    private readonly access: BookingAccessService,
    private readonly enrollment: WaitlistEnrollmentService,
    private readonly bookings: BookingsFacade,
    private readonly clientNotifications: ClientNotificationsFacade,
  ) {}

  @ApiOperation({
    summary: '«Записать» a guest of the waitlist out of turn',
    description:
      'Books the guest with the seats, contacts and channel they joined with; they leave the line. Before the session starts. With booking.own:write only in the sessions the caller leads. The guest gets the message of an ordinary staff booking, not «Место освободилось».',
  })
  @ApiOkResponse({ type: ApiResponse(BookingWriteResponseDto) })
  @ApiNotFoundResponse({
    description: 'GROUP_SESSION_NOT_FOUND; WAITLIST_ENTRY_NOT_FOUND',
  })
  @ApiConflictResponse({
    description:
      'GROUP_SESSION_FULL { seats, taken, heldForWaitlist }: send allowOverbook after the confirmation; WAITLIST_ENTRY_CLOSED: the guest left or was booked; GROUP_SESSION_CLOSED; LOCATION_FEATURE_DISABLED',
  })
  @RequiresLocationFeature(LocationFeature.GROUPS)
  @Permissions([Write(Claim.BOOKING), Write(Claim.BOOKING_OWN)])
  @Post(':entryId/enroll')
  @HttpCode(HttpStatus.OK)
  async enroll(
    @Param('locationId', ParseUUIDPipe) locationId: string,
    @Param('sessionId', ParseUUIDPipe) sessionId: string,
    @Param('entryId', ParseUUIDPipe) entryId: string,
    @Body() dto: EnrollWaitlistEntryDto,
    @TokenPayload() token: TokenPayloadDto,
  ): Promise<BaseResponseDto<BookingWriteResponseDto>> {
    const session = await this.sessions.forBooking(locationId, sessionId);
    const ownStaffId = await this.access.assertManageSession(token, session);
    const booking = await this.enrollment.enrollByStaff(session.id, entryId, {
      actor: auditActorFromToken(token, locationId),
      allowOverbook: dto.allowOverbook ?? false,
      ownStaffId,
    });
    return BaseResponseDto.success(
      BookingWriteResponseDto.fromBooking(
        booking,
        await this.clientNotifications.expectedNotice(
          null,
          booking,
          booking.updatedAt,
        ),
        await this.bookings.versionOf(booking.id),
      ),
    );
  }

  @ApiOperation({
    summary: 'Take a guest off the waitlist',
    description:
      'The guest is not told. The next guests may be booked at once when seats are free. Safe to repeat.',
  })
  @ApiNoContentResponse()
  @ApiNotFoundResponse({
    description: 'GROUP_SESSION_NOT_FOUND; WAITLIST_ENTRY_NOT_FOUND',
  })
  @ApiConflictResponse({
    description: 'WAITLIST_ENTRY_CLOSED: the guest was booked meanwhile',
  })
  @RequiresLocationFeature(LocationFeature.GROUPS)
  @Permissions([Write(Claim.BOOKING), Write(Claim.BOOKING_OWN)])
  @Delete(':entryId')
  @HttpCode(HttpStatus.NO_CONTENT)
  async remove(
    @Param('locationId', ParseUUIDPipe) locationId: string,
    @Param('sessionId', ParseUUIDPipe) sessionId: string,
    @Param('entryId', ParseUUIDPipe) entryId: string,
    @TokenPayload() token: TokenPayloadDto,
  ): Promise<void> {
    const session = await this.sessions.forBooking(locationId, sessionId);
    await this.access.assertManageSession(token, session);
    await this.enrollment.remove(
      session.id,
      entryId,
      auditActorFromToken(token, locationId),
    );
  }
}
