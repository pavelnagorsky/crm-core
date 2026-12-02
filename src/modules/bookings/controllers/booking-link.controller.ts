import { Controller, Get, Header, Param } from '@nestjs/common';
import {
  ApiNotFoundResponse,
  ApiOkResponse,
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
      'Open the short link from an SMS: a management token of its booking',
    description:
      'code: 7 characters [0-9A-Za-z] from <domain>/v/<code>. Each call issues a new token',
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
}
