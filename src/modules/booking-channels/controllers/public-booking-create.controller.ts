import {
  Body,
  Controller,
  Header,
  Headers,
  Param,
  ParseUUIDPipe,
  Post,
  Req,
} from '@nestjs/common';
import {
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiForbiddenResponse,
  ApiHeader,
  ApiNotFoundResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import type { Request } from 'express';
import { ApiResponse } from '../../../shared/dto/api-response.dto.js';
import { BaseResponseDto } from '../../../shared/dto/base-response.dto.js';
import { PublicBookingCreatedResponseDto } from '../dto/public-booking-created-response.dto.js';
import { ClientBookingViewService } from '../services/client-booking-view.service.js';
import { ClientNotificationsFacade } from '../../client-notifications/client-notifications.facade.js';
import { ClientBotPageCodes } from '../../client-bot/services/client-bot-page-codes.service.js';
import { BookingClientTokenService } from '../../bookings/services/booking-client-token.service.js';
import {
  clientIp,
  requestOrigin,
} from '../../../shared/http/request-context.js';
import { BookingCommands } from '../../bookings/booking-commands.js';
import { PublicCreateBookingDto } from '../../bookings/dto/public-create-booking.dto.js';
import { BookingTrafficService } from '../../booking-traffic/services/booking-traffic.service.js';
import { BookingChannelAttributionService } from '../services/booking-channel-attribution.service.js';

@ApiTags('Bookings')
@Controller()
export class PublicBookingCreateController {
  constructor(
    private readonly attribution: BookingChannelAttributionService,
    private readonly bookingCommands: BookingCommands,
    private readonly clientTokens: BookingClientTokenService,
    private readonly traffic: BookingTrafficService,
    private readonly view: ClientBookingViewService,
    private readonly notifications: ClientNotificationsFacade,
    private readonly pageCodes: ClientBotPageCodes,
  ) {}

  @ApiOperation({
    summary: 'Create an online booking',
    description:
      'Public, for clients. With X-Phone-Token of the same phone the lines go by the guest abonements (AUTO, items[].abonement NONE - pay separately), chosen again under the abonement locks (docs/loyalty-stage3-api.md, section 9). Without the token no abonement applies. PRICE_CHANGED only when the total went up; a lower total books and the response carries it.',
  })
  @ApiHeader({
    name: 'X-Phone-Token',
    required: false,
    description: 'phoneToken of the confirmed booking phone',
  })
  @ApiCreatedResponse({ type: ApiResponse(PublicBookingCreatedResponseDto) })
  @ApiNotFoundResponse({ description: 'Location, service, or staff not found' })
  @ApiForbiddenResponse({
    description:
      'Location is closed for public booking, or this phone is banned from online booking',
  })
  @ApiConflictResponse({
    description:
      'Slot is no longer available, idempotency key was reused for a different request, or the price changed (PRICE_CHANGED, payload { expectedTotal, total, items: [{ serviceId, serviceTitle, staffId, staffName, price }] }): confirm the new total and send the request again with expectedTotal = total and a new idempotency key',
  })
  @Post('public/locations/:locationId/bookings')
  @Header('Cache-Control', 'no-store')
  async createPublic(
    @Param('locationId', ParseUUIDPipe) locationId: string,
    @Body() dto: PublicCreateBookingDto,
    @Req() req: Request,
    @Headers('x-phone-token') phoneToken: string | undefined,
  ): Promise<BaseResponseDto<PublicBookingCreatedResponseDto>> {
    const attribution = await this.attribution.resolve(
      locationId,
      dto.bookingPageId,
      dto.bookingWidgetId,
    );
    const { botChatCode } = dto;
    const booking = await this.bookingCommands.createPublic(
      locationId,
      dto,
      attribution,
      this.traffic.classify(dto.traffic),
      {
        ip: clientIp(req),
        origin: requestOrigin(req),
        phoneToken,
        onInserted: botChatCode
          ? (made, tx) => this.pageCodes.redeem(botChatCode, made, tx)
          : undefined,
      },
    );
    const token = this.clientTokens.generateClientToken(booking.id);
    const [view, shortUrl, sms] = await Promise.all([
      this.view.build(booking),
      this.notifications.shortLink(booking.id),
      this.notifications.bookingSmsOutlook(booking.id),
    ]);
    return BaseResponseDto.success({
      id: booking.id,
      token,
      manageUrl: this.clientTokens.managementUrl(token),
      shortUrl,
      booking: view,
      manageLinkSent: Boolean(booking.clientEmail) || sms.bookedSmsWithLink,
    });
  }
}
