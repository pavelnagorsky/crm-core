import {
  Controller,
  Header,
  HttpStatus,
  Post,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiCreatedResponse,
  ApiNotFoundResponse,
  ApiOperation,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { ApiResponse } from '../../../shared/dto/api-response.dto.js';
import { BaseResponseDto } from '../../../shared/dto/base-response.dto.js';
import { AppException } from '../../../shared/exceptions/app.exception.js';
import { ErrorCode } from '../../../shared/validation/error-codes.enum.js';
import { ClientBooking } from '../../bookings/decorators/client-booking.decorator.js';
import { JwtBookingClientGuard } from '../../bookings/guards/jwt-booking-client.guard.js';
import type { BookingWithItems } from '../../bookings/interfaces/booking-with-items.interface.js';
import { ClientBotLinkDto } from '../dto/client-bot-link.dto.js';
import { PublicBots } from '../services/public-bots.service.js';

@ApiTags('Client bot')
@ApiBearerAuth('booking-client-token')
@ApiUnauthorizedResponse({ description: 'Invalid or expired booking link' })
@UseGuards(JwtBookingClientGuard)
@Controller('public/bookings/me/bot-link')
export class PublicBookingBotLinkController {
  constructor(private readonly bots: PublicBots) {}

  @Post()
  @Header('Cache-Control', 'no-store')
  @ApiOperation({
    summary: 'A link that opens own booking in the Telegram bot',
    description:
      'By the client management token. Works for 7 days and for one Telegram account: its reminders go there.',
  })
  @ApiCreatedResponse({ type: ApiResponse(ClientBotLinkDto) })
  @ApiNotFoundResponse({
    description: 'CLIENT_BOT_NOT_FOUND: the salon has no bot open to clients',
  })
  async create(
    @ClientBooking() booking: BookingWithItems,
  ): Promise<BaseResponseDto<ClientBotLinkDto>> {
    const url = await this.bots.bookingUrl(booking);
    if (!url)
      throw new AppException(
        ErrorCode.CLIENT_BOT_NOT_FOUND,
        HttpStatus.NOT_FOUND,
      );
    return BaseResponseDto.success(ClientBotLinkDto.from(url));
  }
}
