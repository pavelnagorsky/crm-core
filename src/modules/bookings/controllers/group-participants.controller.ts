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
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { ApiResponseArray } from '../../../shared/dto/api-response-array.dto.js';
import { ApiResponse } from '../../../shared/dto/api-response.dto.js';
import { BaseResponseDto } from '../../../shared/dto/base-response.dto.js';
import { Claim } from '../../access/enums/claim.enum.js';
import { Write } from '../../access/utils/permission.js';
import { auditActorFromToken } from '../../audit/utils/audit-actor-from-token.js';
import { Permissions } from '../../auth/decorators/permissions.decorator.js';
import { TokenPayload } from '../../auth/decorators/token-payload.decorator.js';
import { TokenPayloadDto } from '../../auth/dto/token-payload.dto.js';
import { ClientNotificationsFacade } from '../../client-notifications/client-notifications.facade.js';
import { GroupSessionsFacade } from '../../group-sessions/group-sessions.facade.js';
import { BookingWriteResponseDto } from '../dto/booking-write-response.dto.js';
import { BulkBookingIdsDto } from '../dto/bulk-booking-ids.dto.js';
import { BulkBookingResultDto } from '../dto/bulk-booking-result.dto.js';
import { BulkPayBookingsDto } from '../dto/bulk-pay-bookings.dto.js';
import { ClientBookingSlotsRequestDto } from '../dto/client-booking-slots-request.dto.js';
import { MoveToSessionDto } from '../dto/move-to-session.dto.js';
import { StaffMoveSessionDto } from '../dto/staff-move-session.dto.js';
import { UpdateBookingSeatsDto } from '../dto/update-booking-seats.dto.js';
import { BookingWithItems } from '../interfaces/booking-with-items.interface.js';
import { atShownVersion } from '../rules/at-shown-version.rules.js';
import { BookingAccessService } from '../services/booking-access.service.js';
import { BookingReadService } from '../services/read/booking-read.service.js';
import { StaffMoveSessionsService } from '../services/read/staff-move-sessions.service.js';
import { BookingBulkActionsService } from '../services/write/booking-bulk-actions.service.js';
import { GroupParticipantService } from '../services/write/group-participant.service.js';

/** Participants of group sessions: seats, another session, the actions of the whole group. */
@ApiTags('Bookings')
@Controller('locations/:locationId/bookings')
export class GroupParticipantsController {
  constructor(
    private readonly read: BookingReadService,
    private readonly access: BookingAccessService,
    private readonly participants: GroupParticipantService,
    private readonly bulk: BookingBulkActionsService,
    private readonly clientNotifications: ClientNotificationsFacade,
    private readonly moveTargets: StaffMoveSessionsService,
    private readonly sessions: GroupSessionsFacade,
  ) {}

  @ApiOperation({
    summary: 'Change the seats of a booking',
    description:
      'For a booking in a group session. The price is counted again for the new number of seats; a custom price is reset.',
  })
  @ApiOkResponse({ type: ApiResponse(BookingWriteResponseDto) })
  @ApiBadRequestResponse({
    description:
      'BOOKING_PARTY_NOT_ALLOWED: more than the service allows in one booking; BOOKING_REPRICE_COMPLETED: a cancelled or missed visit, or a completed one that goes by an abonement',
  })
  @ApiNotFoundResponse({ description: 'Booking not found' })
  @ApiConflictResponse({
    description:
      'GROUP_SESSION_FULL { seats, taken, heldForWaitlist } without allowOverbook; BOOKING_NOT_IN_GROUP_SESSION; GROUP_SESSION_CLOSED: the session was cancelled; BOOKING_CONCURRENT_UPDATE',
  })
  @Permissions([Write(Claim.BOOKING), Write(Claim.BOOKING_OWN)])
  @Put(':id/seats')
  async changeSeats(
    @Param('locationId', ParseUUIDPipe) locationId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateBookingSeatsDto,
    @TokenPayload() token: TokenPayloadDto,
  ): Promise<BaseResponseDto<BookingWriteResponseDto>> {
    const actor = auditActorFromToken(token, locationId);
    return this.edit(locationId, id, dto.expectedVersion, token, (booking) =>
      this.participants.changeSeats(booking, dto, actor),
    );
  }

  @ApiOperation({
    summary: 'List group sessions a booking can move to',
    description:
      'Scheduled sessions of the same service in the local days from..to, full ones too, without the session of the booking. By start time. With booking.own:write only the sessions the caller leads.',
  })
  @ApiOkResponse({ type: ApiResponseArray(StaffMoveSessionDto) })
  @ApiBadRequestResponse({ description: 'Invalid date range' })
  @ApiNotFoundResponse({ description: 'Booking not found' })
  @ApiConflictResponse({ description: 'BOOKING_NOT_IN_GROUP_SESSION' })
  @Permissions([Write(Claim.BOOKING), Write(Claim.BOOKING_OWN)])
  @Get(':id/move-sessions')
  async moveSessions(
    @Param('locationId', ParseUUIDPipe) locationId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Query() dto: ClientBookingSlotsRequestDto,
    @TokenPayload() token: TokenPayloadDto,
  ): Promise<BaseResponseDto<StaffMoveSessionDto[]>> {
    const booking = await this.read.findByIdInLocation(locationId, id);
    await this.access.assertEdit(token, booking);
    const ownStaffId = await this.access.createStaffId(token, locationId);
    const sessions = await this.moveTargets.list(booking, dto, ownStaffId);
    return BaseResponseDto.success(sessions.map(StaffMoveSessionDto.from));
  }

  @ApiOperation({
    summary: 'Move a booking to another group session',
    description:
      'Only to a session of the same service. The booking takes the time and the staff member of the session; the price stays, as in any move by staff.',
  })
  @ApiOkResponse({ type: ApiResponse(BookingWriteResponseDto) })
  @ApiBadRequestResponse({
    description:
      'BOOKING_STATUS_BEFORE_START: a completed visit to a session that has not started; BOOKING_REPRICE_COMPLETED: a cancelled or missed visit',
  })
  @ApiNotFoundResponse({
    description: 'Booking not found; GROUP_SESSION_NOT_FOUND',
  })
  @ApiConflictResponse({
    description:
      'GROUP_SESSION_FULL { seats, taken, heldForWaitlist } without allowOverbook; GROUP_SESSION_OTHER_SERVICE; GROUP_SESSION_CLOSED; BOOKING_GROUP_CLIENT_EXISTS: the client is in that session already; GROUP_SESSION_CONCURRENT_UPDATE; BOOKING_NOT_IN_GROUP_SESSION; BOOKING_CONCURRENT_UPDATE',
  })
  @Permissions([Write(Claim.BOOKING), Write(Claim.BOOKING_OWN)])
  @Post(':id/move-to-session')
  @HttpCode(HttpStatus.OK)
  async moveToSession(
    @Param('locationId', ParseUUIDPipe) locationId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: MoveToSessionDto,
    @TokenPayload() token: TokenPayloadDto,
  ): Promise<BaseResponseDto<BookingWriteResponseDto>> {
    const actor = auditActorFromToken(token, locationId);
    return this.edit(
      locationId,
      id,
      dto.expectedVersion,
      token,
      async (booking) => {
        // booking.own: the session to move to is the caller's too.
        await this.access.assertManageSession(
          token,
          await this.sessions.forBooking(locationId, dto.groupSessionId),
        );
        return this.participants.moveToSession(
          booking,
          {
            groupSessionId: dto.groupSessionId,
            allowOverbook: dto.allowOverbook === true,
            expectedTotal: null,
          },
          actor,
        );
      },
    );
  }

  @ApiOperation({
    summary: 'Complete several visits',
    description:
      'Only started visits. Each booking is its own step: a refused one is listed in skipped with its reason and does not stop the others. A completed visit counts as done.',
  })
  @ApiOkResponse({ type: ApiResponse(BulkBookingResultDto) })
  @Permissions([Write(Claim.BOOKING), Write(Claim.BOOKING_OWN)])
  @Post('complete')
  @HttpCode(HttpStatus.OK)
  async completeMany(
    @Param('locationId', ParseUUIDPipe) locationId: string,
    @Body() dto: BulkBookingIdsDto,
    @TokenPayload() token: TokenPayloadDto,
  ): Promise<BaseResponseDto<BulkBookingResultDto>> {
    return BaseResponseDto.success(
      await this.bulk.complete(locationId, dto.bookingIds, token),
    );
  }

  @ApiOperation({
    summary: 'Pay several visits',
    description:
      'All in one way, each for its whole amount due. Each booking is its own step, as PUT bookings/:id/payment with expectNoPayment: a paid one is skipped with PAYMENT_ALREADY_RECORDED, one with nothing due with PAYMENT_NOTHING_DUE. A retry with the same idempotencyKey pays nothing twice.',
  })
  @ApiOkResponse({ type: ApiResponse(BulkBookingResultDto) })
  @Permissions([Write(Claim.BOOKING), Write(Claim.BOOKING_OWN)])
  @Post('pay')
  @HttpCode(HttpStatus.OK)
  async payMany(
    @Param('locationId', ParseUUIDPipe) locationId: string,
    @Body() dto: BulkPayBookingsDto,
    @TokenPayload() token: TokenPayloadDto,
  ): Promise<BaseResponseDto<BulkBookingResultDto>> {
    return BaseResponseDto.success(await this.bulk.pay(locationId, dto, token));
  }

  private async edit(
    locationId: string,
    id: string,
    expectedVersion: number,
    token: TokenPayloadDto,
    change: (booking: BookingWithItems) => Promise<BookingWithItems>,
  ): Promise<BaseResponseDto<BookingWriteResponseDto>> {
    const current = atShownVersion(
      await this.read.findByIdInLocation(locationId, id),
      { expectedVersion },
    );
    await this.access.assertEdit(token, current);
    // Read before the change: its own events change it later.
    const known = await this.clientNotifications.knownBooking(id);
    const booking = await change(current);
    return BaseResponseDto.success(
      BookingWriteResponseDto.fromBooking(
        booking,
        await this.clientNotifications.expectedNotice(
          known,
          booking,
          booking.updatedAt,
        ),
        await this.read.versionOf(id),
      ),
    );
  }
}
