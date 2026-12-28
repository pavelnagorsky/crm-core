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
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { ApiResponse } from '../../../shared/dto/api-response.dto.js';
import { BaseResponseDto } from '../../../shared/dto/base-response.dto.js';
import { TelegramContactDto } from '../../telegram/dto/telegram-contact.dto.js';
import { TelegramBotKeyGuard } from '../../telegram/guards/telegram-bot-key.guard.js';
import { ClientBotCreationOpenedDto } from '../dto/client-bot-creation-opened.dto.js';
import { ClientBotRegisteredDto } from '../dto/client-bot-registered.dto.js';
import { OpenClientBotCreationDto } from '../dto/open-client-bot-creation.dto.js';
import { RegisterClientBotDto } from '../dto/register-client-bot.dto.js';
import { ClientBotCreations } from '../services/client-bot-creations.service.js';
import { ClientBots } from '../services/client-bots.service.js';

/** The bot of the team, by its key: owners create bots of their salons there. */
@ApiTags('Telegram bot')
@ApiHeader({ name: 'X-Bot-Key', required: true })
@ApiUnauthorizedResponse({ description: 'Wrong key of the bot' })
@Controller('telegram/client-bots')
@UseGuards(TelegramBotKeyGuard)
export class ClientBotCreationController {
  constructor(
    private readonly creations: ClientBotCreations,
    private readonly bots: ClientBots,
  ) {}

  @Post('open')
  @HttpCode(HttpStatus.OK)
  @Header('Cache-Control', 'no-store')
  @ApiOperation({ summary: 'An owner opened the link that creates a bot' })
  @ApiOkResponse({ type: ApiResponse(ClientBotCreationOpenedDto) })
  async open(
    @Body() dto: OpenClientBotCreationDto,
  ): Promise<BaseResponseDto<ClientBotCreationOpenedDto>> {
    return BaseResponseDto.success(
      ClientBotCreationOpenedDto.from(
        await this.creations.open(dto.token, TelegramContactDto.toContact(dto)),
      ),
    );
  }

  @Post()
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'A managed bot was created or got a new token',
    description: 'UNKNOWN: nobody asked for it here in the last 30 minutes.',
  })
  @ApiOkResponse({ type: ApiResponse(ClientBotRegisteredDto) })
  async register(
    @Body() dto: RegisterClientBotDto,
  ): Promise<BaseResponseDto<ClientBotRegisteredDto>> {
    return BaseResponseDto.success(
      ClientBotRegisteredDto.from(
        await this.bots.register(RegisterClientBotDto.toManaged(dto)),
      ),
    );
  }
}
