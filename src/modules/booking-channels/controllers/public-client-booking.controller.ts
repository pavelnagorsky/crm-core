import {
  Body,
  Controller,
  Delete,
  Get,
  Header,
  HttpCode,
  HttpStatus,
  NotFoundException,
  Post,
  Put,
  Query,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiConflictResponse,
  ApiForbiddenResponse,
  ApiNoContentResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { ApiResponseArray } from '../../../shared/dto/api-response-array.dto.js';
import { ApiResponse } from '../../../shared/dto/api-response.dto.js';
import { BaseResponseDto } from '../../../shared/dto/base-response.dto.js';
import { AuditActorRole } from '../../audit/enums/audit-actor-role.enum.js';
import { ClientsService } from '../../clients/services/clients.service.js';
import { ClientReviewDto } from '../../reviews/dto/client-review.dto.js';
import { SubmitReviewDto } from '../../reviews/dto/submit-review.dto.js';
import { ClientBooking } from '../../bookings/decorators/client-booking.decorator.js';
import { CancelBookingDto } from '../../bookings/dto/cancel-booking.dto.js';
import { ClientBookingSlotsRequestDto } from '../../bookings/dto/client-booking-slots-request.dto.js';
import { PublicAvailableSlotsDayDto } from '../../bookings/dto/public-available-slots-day.dto.js';
import { PublicGroupSessionsDayDto } from '../../bookings/dto/public-group-sessions-day.dto.js';
import { RescheduleClientBookingDto } from '../../bookings/dto/reschedule-client-booking.dto.js';
import { JwtBookingClientGuard } from '../../bookings/guards/jwt-booking-client.guard.js';
import type { BookingWithItems } from '../../bookings/interfaces/booking-with-items.interface.js';
import { BookingClientService } from '../../bookings/services/booking-client.service.js';
import { ClientBookingResponseDto } from '../dto/client-booking-response.dto.js';
import { ClientBookingViewService } from '../services/client-booking-view.service.js';

@ApiTags('Bookings')
@ApiBearerAuth('booking-client-token')
@ApiUnauthorizedResponse({ description: 'Invalid or expired booking link' })
@UseGuards(JwtBookingClientGuard)
@Controller('public/bookings/me')
export class PublicClientBookingController {
  constructor(
    private readonly bookings: BookingClientService,
    private readonly view: ClientBookingViewService,
    private readonly clients: ClientsService,
  ) {}

  @ApiOperation({
    summary: 'Get own booking',
    description: 'By the client management token.',
  })
  @ApiOkResponse({ type: ApiResponse(ClientBookingResponseDto) })
  @Get()
  @Header('Cache-Control', 'no-store')
  async getByClientToken(
    @ClientBooking() booking: BookingWithItems,
  ): Promise<BaseResponseDto<ClientBookingResponseDto>> {
    return BaseResponseDto.success(await this.view.build(booking));
  }

  @ApiOperation({
    summary: 'Save the review of own visit',
    description:
      'Creates or edits the review. One review per booking, no deletion.',
  })
  @ApiForbiddenResponse({
    description:
      'REVIEW_NOT_ALLOWED: the visit is not completed or reviews are disabled',
  })
  @ApiBadRequestResponse({ description: 'Invalid rating or text' })
  @ApiOkResponse({ type: ApiResponse(ClientReviewDto) })
  @Put('review')
  @Header('Cache-Control', 'no-store')
  async submitReview(
    @ClientBooking() booking: BookingWithItems,
    @Body() dto: SubmitReviewDto,
  ): Promise<BaseResponseDto<ClientReviewDto>> {
    return BaseResponseDto.success(
      ClientReviewDto.fromEntity(
        await this.bookings.submitReview(booking, dto),
      ),
    );
  }

  @ApiOperation({
    summary: 'Cancel own booking',
    description: 'By the client management token.',
  })
  @ApiForbiddenResponse({
    description:
      'BOOKING_CLIENT_ACTION_UNAVAILABLE: only upcoming pending or confirmed bookings can be cancelled',
  })
  @ApiConflictResponse({
    description:
      'BOOKING_CLIENT_CHANGE_DEADLINE_PASSED: the location change deadline has passed or guest changes are off; or the booking is already cancelled or changed concurrently',
  })
  @ApiOkResponse({ type: ApiResponse(ClientBookingResponseDto) })
  @Post('cancel')
  @HttpCode(HttpStatus.OK)
  @Header('Cache-Control', 'no-store')
  async cancelByClientToken(
    @ClientBooking() booking: BookingWithItems,
    @Body() dto: CancelBookingDto,
  ): Promise<BaseResponseDto<ClientBookingResponseDto>> {
    const cancelled = await this.bookings.cancelByClient(booking, dto);
    return BaseResponseDto.success(await this.view.build(cancelled));
  }

  @ApiOperation({
    summary: 'List available times for moving own booking',
    description:
      'The booking keeps its staff and services. Each time has the price the booking would have there (docs/pricing-stage5-api.md): its services, staff and custom prices at that start, its client, promo code and channel, promotions by the day the booking was made, lead time from now. Send price as expectedTotal of the reschedule. staffIds are the staff of the booking items. A booking that cannot be priced any more (a service deactivated or the bundle edited) shows its current total at every time, without listPrice and promotionId, and moves at its prices.',
  })
  @ApiBadRequestResponse({
    description: 'Invalid date range or range longer than 62 days',
  })
  @ApiForbiddenResponse({
    description:
      'BOOKING_CLIENT_ACTION_UNAVAILABLE: this booking can no longer be rescheduled',
  })
  @ApiConflictResponse({
    description:
      'BOOKING_CLIENT_CHANGE_DEADLINE_PASSED: the location change deadline has passed or guest changes are off. BOOKING_GROUP_PARTICIPANT_LOCKED: the booking is in a group session, ask group-sessions',
  })
  @ApiOkResponse({ type: ApiResponseArray(PublicAvailableSlotsDayDto) })
  @Get('available-slots')
  @Header('Cache-Control', 'no-store')
  async getClientAvailableSlots(
    @ClientBooking() booking: BookingWithItems,
    @Query() dto: ClientBookingSlotsRequestDto,
  ): Promise<BaseResponseDto<PublicAvailableSlotsDayDto[]>> {
    const days = await this.bookings.availableSlots(booking, dto);
    return BaseResponseDto.success(
      days.map((day) => PublicAvailableSlotsDayDto.fromResult(day)),
    );
  }

  @ApiOperation({
    summary: 'List group sessions own booking can move to',
    description:
      'Sessions by day. Sessions of the same service with seats for the whole booking (partySize), and the session it is in now. Each has the price the booking would have there.',
  })
  @ApiBadRequestResponse({ description: 'Invalid date range' })
  @ApiForbiddenResponse({
    description:
      'BOOKING_CLIENT_ACTION_UNAVAILABLE: this booking can no longer be rescheduled',
  })
  @ApiConflictResponse({
    description:
      'BOOKING_CLIENT_CHANGE_DEADLINE_PASSED; BOOKING_NOT_IN_GROUP_SESSION: an ordinary visit, ask available-slots',
  })
  @ApiOkResponse({ type: ApiResponseArray(PublicGroupSessionsDayDto) })
  @Get('group-sessions')
  @Header('Cache-Control', 'no-store')
  async getClientGroupSessions(
    @ClientBooking() booking: BookingWithItems,
    @Query() dto: ClientBookingSlotsRequestDto,
  ): Promise<BaseResponseDto<PublicGroupSessionsDayDto[]>> {
    const days = await this.bookings.availableSessions(booking, dto);
    return BaseResponseDto.success(
      days.map(PublicGroupSessionsDayDto.fromResult),
    );
  }

  @ApiOperation({
    summary: 'Reschedule own booking',
    description:
      'The booking keeps its staff, services and duration; the price is recalculated for the new time. The price follows the new time both ways, by the rules of available-slots (docs/pricing-stage5-api.md). expectedTotal is the price of the chosen slot. A booking in a group session moves with groupSessionId instead of startAt.',
  })
  @ApiBadRequestResponse({
    description: 'Invalid local datetime or expectedTotal',
  })
  @ApiForbiddenResponse({
    description:
      'BOOKING_CLIENT_ACTION_UNAVAILABLE: this booking can no longer be rescheduled',
  })
  @ApiConflictResponse({
    description:
      'BOOKING_CLIENT_CHANGE_DEADLINE_PASSED: the location change deadline has passed or guest changes are off. The slot is unavailable or the booking changed concurrently. PRICE_CHANGED { expectedTotal, total, items: [{ serviceId, serviceTitle, staffId, staffName, price }], promoCode }: the price at this time differs, confirm and send again with expectedTotal = total. PROMOTION_NOT_APPLICABLE: a limited promotion ran out meanwhile, reload the times. A group session: BOOKING_GROUP_PARTICIPANT_LOCKED (startAt sent), GROUP_SESSION_FULL { seats, taken, heldForWaitlist }, GROUP_SESSION_CLOSED, GROUP_SESSION_OTHER_SERVICE, GROUP_SESSION_CONCURRENT_UPDATE, BOOKING_GROUP_CLIENT_EXISTS',
  })
  @ApiOkResponse({ type: ApiResponse(ClientBookingResponseDto) })
  @Post('reschedule')
  @HttpCode(HttpStatus.OK)
  @Header('Cache-Control', 'no-store')
  async rescheduleByClientToken(
    @ClientBooking() booking: BookingWithItems,
    @Body() dto: RescheduleClientBookingDto,
  ): Promise<BaseResponseDto<ClientBookingResponseDto>> {
    const updated = await this.bookings.rescheduleByClient(booking, dto);
    return BaseResponseDto.success(await this.view.build(updated));
  }

  @ApiOperation({
    summary: 'Opt out of the mailings of a brand',
    description: 'For the client of the booking.',
  })
  @ApiNoContentResponse()
  @ApiNotFoundResponse({ description: 'The booking has no client' })
  @Post('mailings-opt-out')
  @HttpCode(HttpStatus.NO_CONTENT)
  async optOutOfMailings(
    @ClientBooking() booking: BookingWithItems,
  ): Promise<void> {
    await this.setMailingsOptOut(booking, true);
  }

  @ApiOperation({
    summary: 'Opt back in to the mailings of a brand',
    description: 'For the client of the booking.',
  })
  @ApiNoContentResponse()
  @ApiNotFoundResponse({ description: 'The booking has no client' })
  @Delete('mailings-opt-out')
  @HttpCode(HttpStatus.NO_CONTENT)
  async optInToMailings(
    @ClientBooking() booking: BookingWithItems,
  ): Promise<void> {
    await this.setMailingsOptOut(booking, false);
  }

  private async setMailingsOptOut(
    booking: BookingWithItems,
    optedOut: boolean,
  ): Promise<void> {
    if (!booking.clientId) throw new NotFoundException('Client not found');
    await this.clients.setMailingsOptOut(booking.clientId, optedOut, {
      name: `${booking.clientFirstName} ${booking.clientLastName}`.trim(),
      role: AuditActorRole.CLIENT,
    });
  }
}
