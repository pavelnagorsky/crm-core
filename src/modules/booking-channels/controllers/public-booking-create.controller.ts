import {
  Body,
  Controller,
  Header,
  Param,
  ParseUUIDPipe,
  Post,
  Req,
} from '@nestjs/common';
import {
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiForbiddenResponse,
  ApiNotFoundResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import type { Request } from 'express';
import { ApiResponse } from '../../../shared/dto/api-response.dto.js';
import { BaseResponseDto } from '../../../shared/dto/base-response.dto.js';
import { PublicBookingCreatedResponseDto } from '../../bookings/dto/public-booking-created-response.dto.js';
import { ClientBookingResponseDto } from '../../bookings/dto/client-booking-response.dto.js';
import { BookingClientTokenService } from '../../../shared/booking-client-token/booking-client-token.service.js';
import {
  clientIp,
  requestOrigin,
} from '../../../shared/http/request-context.js';
import { BookingCreateFacade } from '../../bookings/booking-create.facade.js';
import { PublicCreateBookingDto } from '../../bookings/dto/public-create-booking.dto.js';
import { BookingTrafficService } from '../../booking-traffic/services/booking-traffic.service.js';
import { BookingChannelAttributionService } from '../services/booking-channel-attribution.service.js';

@ApiTags('Bookings')
@Controller()
export class PublicBookingCreateController {
  constructor(
    private readonly attribution: BookingChannelAttributionService,
    private readonly bookingCreateService: BookingCreateFacade,
    private readonly clientTokens: BookingClientTokenService,
    private readonly traffic: BookingTrafficService,
  ) {}

  @ApiOperation({ summary: 'Book an appointment (public / client-facing)' })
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
  ): Promise<BaseResponseDto<PublicBookingCreatedResponseDto>> {
    const attribution = await this.attribution.resolve(
      locationId,
      dto.bookingPageId,
      dto.bookingWidgetId,
    );
    const booking = await this.bookingCreateService.createPublicBooking(
      locationId,
      dto,
      attribution,
      this.traffic.classify(dto.traffic),
      { ip: clientIp(req), origin: requestOrigin(req) },
    );
    const token = this.clientTokens.generateClientToken(booking.id);
    return BaseResponseDto.success({
      id: booking.id,
      token,
      manageUrl: this.clientTokens.managementUrl(token),
      booking: ClientBookingResponseDto.fromBooking(booking),
    });
  }
}
