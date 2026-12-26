import { Controller, Get, Header, Param, ParseUUIDPipe } from '@nestjs/common';
import {
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { ApiResponse } from '../../../shared/dto/api-response.dto.js';
import { BaseResponseDto } from '../../../shared/dto/base-response.dto.js';
import { PublicClientBotDto } from '../dto/public-client-bot.dto.js';
import { PublicBots } from '../services/public-bots.service.js';

@ApiTags('Client bot')
@Controller('public/locations/:locationId/client-bot')
export class PublicClientBotController {
  constructor(private readonly bots: PublicBots) {}

  @Get()
  @Header('Cache-Control', 'public, max-age=60')
  @ApiOperation({
    summary: 'The Telegram bot of a location',
    description:
      'For the booking page and the widget. data is null when the salon has no bot open to clients or the bot does not book here.',
  })
  @ApiOkResponse({ type: ApiResponse(PublicClientBotDto) })
  @ApiNotFoundResponse({ description: 'Location not found' })
  async find(
    @Param('locationId', ParseUUIDPipe) locationId: string,
  ): Promise<BaseResponseDto<PublicClientBotDto | null>> {
    const url = await this.bots.urlOf(locationId);
    return BaseResponseDto.success(url ? PublicClientBotDto.from(url) : null);
  }
}
