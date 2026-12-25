import {
  Body,
  Controller,
  Header,
  HttpCode,
  HttpStatus,
  Post,
  UseGuards,
} from '@nestjs/common';
import {
  ApiHeader,
  ApiNoContentResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { ApiResponse } from '../../../shared/dto/api-response.dto.js';
import { BaseResponseDto } from '../../../shared/dto/base-response.dto.js';
import { BlockedTelegramDto } from '../dto/blocked-telegram.dto.js';
import { ConnectTelegramDto } from '../dto/connect-telegram.dto.js';
import { TelegramConnectResultDto } from '../dto/telegram-connect-result.dto.js';
import { TelegramContactDto } from '../dto/telegram-contact.dto.js';
import { TelegramSessionDto } from '../dto/telegram-session.dto.js';
import { TelegramBotKeyGuard } from '../guards/telegram-bot-key.guard.js';
import { TelegramConnectService } from '../services/telegram-connect.service.js';
import { TelegramLinksService } from '../services/telegram-links.service.js';
import { TelegramSessionService } from '../services/telegram-session.service.js';

/** The bot itself, by its key; closed from outside by nginx. */
@ApiTags('Telegram bot')
@ApiHeader({ name: 'X-Bot-Key', required: true })
@ApiUnauthorizedResponse({ description: 'Wrong key of the bot' })
@Controller('telegram')
@UseGuards(TelegramBotKeyGuard)
export class TelegramBotController {
  constructor(
    private readonly connecting: TelegramConnectService,
    private readonly sessions: TelegramSessionService,
    private readonly links: TelegramLinksService,
  ) {}

  @Post('links')
  @HttpCode(HttpStatus.OK)
  @Header('Cache-Control', 'no-store')
  @ApiOperation({
    summary: 'Connect a Telegram by the one-time link',
    description:
      'EXPIRED: unknown, used or old. TAKEN: this Telegram belongs to another user. The same link from the same ' +
      'Telegram answers CONNECTED again.',
  })
  @ApiOkResponse({ type: ApiResponse(TelegramConnectResultDto) })
  async connect(
    @Body() dto: ConnectTelegramDto,
  ): Promise<BaseResponseDto<TelegramConnectResultDto>> {
    const { status, link } = await this.connecting.connect(
      dto.token,
      TelegramContactDto.toContact(dto),
    );
    return BaseResponseDto.success(
      TelegramConnectResultDto.from(
        status,
        link && (await this.sessions.build(link)),
      ),
    );
  }

  @Post('session')
  @HttpCode(HttpStatus.OK)
  @Header('Cache-Control', 'no-store')
  @ApiOperation({
    summary: 'Sign in a person for one update of the bot',
    description: 'Also keeps the chat, the username and the name up to date.',
  })
  @ApiOkResponse({ type: ApiResponse(TelegramSessionDto) })
  @ApiNotFoundResponse({ description: 'TELEGRAM_NOT_CONNECTED' })
  async session(
    @Body() dto: TelegramContactDto,
  ): Promise<BaseResponseDto<TelegramSessionDto>> {
    return BaseResponseDto.success(
      TelegramSessionDto.from(
        await this.sessions.open(TelegramContactDto.toContact(dto)),
      ),
    );
  }

  @Post('links/blocked')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'The person blocked the bot: remove the link' })
  @ApiNoContentResponse()
  async blocked(@Body() dto: BlockedTelegramDto): Promise<void> {
    await this.links.removeByTelegram(BigInt(dto.telegramUserId));
  }
}
