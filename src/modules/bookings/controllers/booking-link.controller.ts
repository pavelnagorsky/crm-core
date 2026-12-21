import {
  Controller,
  Get,
  Header,
  Param,
  StreamableFile,
} from '@nestjs/common';
import {
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiProduces,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { ApiResponse } from '../../../shared/dto/api-response.dto.js';
import { BaseResponseDto } from '../../../shared/dto/base-response.dto.js';
import { StrictRateLimit } from '../../../shared/decorators/strict-rate-limit.decorator.js';
import { BookingLinkTokenResponseDto } from '../dto/booking-link-token-response.dto.js';
import { BookingLinkTokenService } from '../services/booking-link-token.service.js';

@ApiTags('Bookings')
@Controller('public/booking-links')
export class BookingLinkController {
  constructor(private readonly shortLinks: BookingLinkTokenService) {}

  @ApiOperation({
    summary:
      'Open a booking short link',
    description:
      'The short link from an SMS gives a management token of its booking. code: 7 characters [0-9A-Za-z] from <domain>/v/<code>. Each call issues a new token',
  })
  @ApiOkResponse({ type: ApiResponse(BookingLinkTokenResponseDto) })
  @ApiNotFoundResponse({
    description:
      'BOOKING_LINK_NOT_FOUND: unknown code, deleted booking, inactive location or the management access has expired',
  })
  @StrictRateLimit()
  @Get(':code')
  @Header('Cache-Control', 'no-store')
  async resolve(
    @Param('code') code: string,
  ): Promise<BaseResponseDto<BookingLinkTokenResponseDto>> {
    return BaseResponseDto.success({
      token: await this.shortLinks.resolveToken(code),
    });
  }

  @ApiOperation({
    summary: 'Download a booking as an iCalendar file',
    description:
      'The booking of a short link. One event in UTC: UID is the booking id, SEQUENCE follows its changes, so importing the file again updates the event. A cancelled booking has STATUS:CANCELLED',
  })
  @ApiProduces('text/calendar')
  @ApiOkResponse({ description: 'iCalendar file', type: String })
  @ApiNotFoundResponse({
    description:
      'BOOKING_LINK_NOT_FOUND: unknown code, deleted booking, inactive location or the management access has expired',
  })
  @StrictRateLimit()
  @Get(':code/calendar.ics')
  @Header('Cache-Control', 'no-store')
  async calendar(@Param('code') code: string): Promise<StreamableFile> {
    return new StreamableFile(
      Buffer.from(await this.shortLinks.calendarFile(code), 'utf-8'),
      {
        type: 'text/calendar; charset=utf-8',
        disposition: 'attachment; filename="booking.ics"',
      },
    );
  }
}
