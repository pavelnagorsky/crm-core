import {
  Body,
  Controller,
  HttpCode,
  HttpStatus,
  Post,
  UseGuards,
} from '@nestjs/common';
import {
  ApiHeader,
  ApiNoContentResponse,
  ApiOperation,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { TelegramBotKeyGuard } from '../../telegram/guards/telegram-bot-key.guard.js';
import { TelegramRequestEventDto } from '../dto/telegram-request-event.dto.js';
import { TelegramRequestsService } from '../services/telegram-requests.service.js';

/** The support bot, by the key of the bots; closed from outside by nginx. */
@ApiTags('Telegram bot')
@ApiHeader({ name: 'X-Bot-Key', required: true })
@ApiUnauthorizedResponse({ description: 'Wrong key of the bot' })
@Controller('telegram/support/requests')
@UseGuards(TelegramBotKeyGuard)
export class TelegramRequestsController {
  constructor(private readonly requests: TelegramRequestsService) {}

  @Post()
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({
    summary: 'What happened in a talk with support',
    description:
      'Who and when, without the text. Events may repeat and come in any order.',
  })
  @ApiNoContentResponse()
  receive(@Body() dto: TelegramRequestEventDto): Promise<void> {
    return this.requests.receive(dto);
  }
}
