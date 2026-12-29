import {
  Body,
  Controller,
  Delete,
  Get,
  Header,
  HttpCode,
  HttpStatus,
  Post,
  Put,
} from '@nestjs/common';
import {
  ApiCreatedResponse,
  ApiNoContentResponse,
  ApiForbiddenResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { ApiResponse } from '../../../shared/dto/api-response.dto.js';
import { BaseResponseDto } from '../../../shared/dto/base-response.dto.js';
import { Auth } from '../../auth/decorators/auth.decorator.js';
import { TokenPayload } from '../../auth/decorators/token-payload.decorator.js';
import { TokenPayloadDto } from '../../auth/dto/token-payload.dto.js';
import { ChooseTelegramBrandDto } from '../dto/choose-telegram-brand.dto.js';
import { SaveTelegramStateDto } from '../dto/save-telegram-state.dto.js';
import { TelegramLinkUrlDto } from '../dto/telegram-link-url.dto.js';
import { TelegramStateDto } from '../dto/telegram-state.dto.js';
import { TelegramConnectService } from '../services/telegram-connect.service.js';
import { TelegramLinksService } from '../services/telegram-links.service.js';
import { TelegramSettings } from '../services/telegram-settings.service.js';

/** «Мои уведомления»: the person's own Telegram. The bot calls it too, with the person's token. */
@ApiTags('Telegram')
@Controller('users/me/telegram')
@Auth()
export class UserTelegramController {
  constructor(
    private readonly settings: TelegramSettings,
    private readonly links: TelegramLinksService,
    private readonly connecting: TelegramConnectService,
  ) {}

  @Get()
  @Header('Cache-Control', 'no-store')
  @ApiOperation({ summary: 'The connected Telegram of the current user' })
  @ApiOkResponse({ type: ApiResponse(TelegramStateDto) })
  async state(
    @TokenPayload() user: TokenPayloadDto,
  ): Promise<BaseResponseDto<TelegramStateDto>> {
    const available = this.settings.enabled;
    return BaseResponseDto.success(
      TelegramStateDto.from(
        available,
        available ? await this.links.findByUser(user.sub) : null,
      ),
    );
  }

  @Post('link-token')
  @ApiOperation({
    summary: 'Make a one-time link that connects a Telegram',
    description:
      'Works once within 10 minutes. A new Telegram replaces the connected one.',
  })
  @ApiCreatedResponse({ type: ApiResponse(TelegramLinkUrlDto) })
  @ApiNotFoundResponse({ description: 'This server has no Telegram bot' })
  async linkToken(
    @TokenPayload() user: TokenPayloadDto,
  ): Promise<BaseResponseDto<TelegramLinkUrlDto>> {
    return BaseResponseDto.success(
      TelegramLinkUrlDto.from(await this.connecting.issueUrl(user)),
    );
  }

  @Delete()
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Disconnect the Telegram; works at once' })
  @ApiNoContentResponse()
  async disconnect(@TokenPayload() user: TokenPayloadDto): Promise<void> {
    await this.links.disconnect(user.sub);
  }

  @Put('brand')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Choose the current business of the bot' })
  @ApiNoContentResponse()
  @ApiForbiddenResponse({ description: 'No access to the business' })
  @ApiNotFoundResponse({ description: 'TELEGRAM_NOT_CONNECTED' })
  async chooseBrand(
    @TokenPayload() user: TokenPayloadDto,
    @Body() dto: ChooseTelegramBrandDto,
  ): Promise<void> {
    await this.links.chooseBrand(user, dto.brandId);
  }

  @Put('state')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({
    summary: 'Remember the location, the opened screen and the menu of the bot',
    description:
      'Absent fields stay as they are. A location of another business chooses that business too.',
  })
  @ApiNoContentResponse()
  @ApiForbiddenResponse({
    description: 'The person does not work in the location',
  })
  @ApiNotFoundResponse({ description: 'TELEGRAM_NOT_CONNECTED' })
  async saveState(
    @TokenPayload() user: TokenPayloadDto,
    @Body() dto: SaveTelegramStateDto,
  ): Promise<void> {
    await this.links.saveState(user, dto);
  }
}
