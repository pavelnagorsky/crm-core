import {
  Body,
  Controller,
  Get,
  Header,
  Headers,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiForbiddenResponse,
  ApiHeader,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import type { GroupWaitlistEntry } from '@prisma/client';
import type { Request } from 'express';
import { ApiResponse } from '../../../shared/dto/api-response.dto.js';
import { BaseResponseDto } from '../../../shared/dto/base-response.dto.js';
import {
  clientIp,
  requestOrigin,
} from '../../../shared/http/request-context.js';
import { BookingTrafficService } from '../../booking-traffic/services/booking-traffic.service.js';
import { WaitlistGuest } from '../../bookings/decorators/waitlist-guest.decorator.js';
import { JoinWaitlistDto } from '../../bookings/dto/join-waitlist.dto.js';
import { JwtWaitlistClientGuard } from '../../bookings/guards/jwt-waitlist-client.guard.js';
import { BookingClientTokenService } from '../../bookings/services/booking-client-token.service.js';
import { WaitlistGuestService } from '../../bookings/services/read/waitlist-guest.service.js';
import { WaitlistTokenService } from '../../bookings/services/waitlist-token.service.js';
import { GroupWaitlistJoinService } from '../../bookings/services/write/group-waitlist-join.service.js';
import { WaitlistGuestLeaveService } from '../../bookings/services/write/waitlist-guest-leave.service.js';
import { LocationService } from '../../location/services/location.service.js';
import { WaitlistGuestResponseDto } from '../dto/waitlist-guest-response.dto.js';
import { WaitlistJoinedResponseDto } from '../dto/waitlist-joined-response.dto.js';
import { BookingChannelAttributionService } from '../services/booking-channel-attribution.service.js';
import { ClientBookingChannelService } from '../services/client-booking-channel.service.js';

@ApiTags('Bookings')
@Controller()
export class PublicWaitlistController {
  constructor(
    private readonly attribution: BookingChannelAttributionService,
    private readonly traffic: BookingTrafficService,
    private readonly joins: GroupWaitlistJoinService,
    private readonly guests: WaitlistGuestService,
    private readonly leaves: WaitlistGuestLeaveService,
    private readonly tokens: WaitlistTokenService,
    private readonly bookingTokens: BookingClientTokenService,
    private readonly channels: ClientBookingChannelService,
    private readonly locations: LocationService,
  ) {}

  @ApiOperation({
    summary: 'Join the waitlist of a group session',
    description:
      'Only when the session has no seats left (seats kept for the line count as taken) and its line still books (waitlistUntil). The phone is checked as for a booking; without the code the guest is booked as a request. With X-Phone-Token of the same phone the booking goes by the guest abonements. A retry with the same idempotencyKey answers with the same entry.',
  })
  @ApiHeader({
    name: 'X-Phone-Token',
    required: false,
    description: 'phoneToken of the confirmed phone',
  })
  @ApiCreatedResponse({ type: ApiResponse(WaitlistJoinedResponseDto) })
  @ApiBadRequestResponse({ description: 'WAITLIST_SEATS_TOO_MANY' })
  @ApiForbiddenResponse({ description: 'BOOKING_NOT_AVAILABLE; CLIENT_BANNED' })
  @ApiNotFoundResponse({ description: 'GROUP_SESSION_NOT_FOUND' })
  @ApiConflictResponse({
    description:
      'GROUP_SESSION_HAS_SEATS { seatsLeft }: book instead; WAITLIST_ALREADY_JOINED: the phone is in line or booked; WAITLIST_CLOSED; GROUP_SESSION_CLOSED; PHONE_VERIFICATION_REQUIRED; PHONE_REQUEST_NOT_ALLOWED; PHONE_REQUEST_LIMIT; BOOKING_IDEMPOTENCY_CONFLICT',
  })
  @Post('public/locations/:locationId/group-sessions/:sessionId/waitlist')
  @Header('Cache-Control', 'no-store')
  async join(
    @Param('locationId', ParseUUIDPipe) locationId: string,
    @Param('sessionId', ParseUUIDPipe) sessionId: string,
    @Body() dto: JoinWaitlistDto,
    @Req() req: Request,
    @Headers('x-phone-token') phoneToken: string | undefined,
  ): Promise<BaseResponseDto<WaitlistJoinedResponseDto>> {
    const attribution = await this.attribution.resolve(
      locationId,
      dto.bookingPageId,
      dto.bookingWidgetId,
    );
    const { entry, position } = await this.joins.join(
      locationId,
      sessionId,
      dto,
      attribution,
      this.traffic.classify(dto.traffic),
      { ip: clientIp(req), origin: requestOrigin(req), phoneToken },
    );
    const token = this.tokens.generate(entry.id);
    return BaseResponseDto.success({
      id: entry.id,
      token,
      statusUrl: this.tokens.statusUrl(token),
      position,
    });
  }

  @ApiOperation({
    summary: 'Get own waitlist entry',
    description: 'For the waitlist page of the guest.',
  })
  @ApiBearerAuth('waitlist-client-token')
  @ApiUnauthorizedResponse({ description: 'Invalid or expired waitlist link' })
  @ApiOkResponse({ type: ApiResponse(WaitlistGuestResponseDto) })
  @UseGuards(JwtWaitlistClientGuard)
  @Get('public/waitlist/me')
  @Header('Cache-Control', 'no-store')
  async me(
    @WaitlistGuest() entry: GroupWaitlistEntry,
  ): Promise<BaseResponseDto<WaitlistGuestResponseDto>> {
    return BaseResponseDto.success(await this.response(entry));
  }

  @ApiOperation({
    summary: 'Leave the waitlist',
    description:
      'The next guests may be booked at once when seats are free. Safe to repeat.',
  })
  @ApiBearerAuth('waitlist-client-token')
  @ApiUnauthorizedResponse({ description: 'Invalid or expired waitlist link' })
  @ApiOkResponse({ type: ApiResponse(WaitlistGuestResponseDto) })
  @ApiConflictResponse({
    description: 'WAITLIST_ENTRY_CLOSED: the guest was booked meanwhile',
  })
  @UseGuards(JwtWaitlistClientGuard)
  @Post('public/waitlist/me/leave')
  @HttpCode(HttpStatus.OK)
  @Header('Cache-Control', 'no-store')
  async leave(
    @WaitlistGuest() entry: GroupWaitlistEntry,
  ): Promise<BaseResponseDto<WaitlistGuestResponseDto>> {
    return BaseResponseDto.success(
      await this.response(await this.leaves.leave(entry)),
    );
  }

  private async response(
    entry: GroupWaitlistEntry,
  ): Promise<WaitlistGuestResponseDto> {
    const settings = await this.locations.getBookingSettings(entry.locationId);
    const [view, channel] = await Promise.all([
      this.guests.view(entry),
      this.channels.resolve(entry, settings.bookingVisibility),
    ]);
    return WaitlistGuestResponseDto.from(
      view,
      channel,
      view.bookingId
        ? this.bookingTokens.managementUrl(
            this.bookingTokens.generateClientToken(view.bookingId),
          )
        : null,
    );
  }
}
