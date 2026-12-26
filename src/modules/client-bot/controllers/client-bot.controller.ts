import {
  Body,
  Controller,
  Get,
  Header,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
} from '@nestjs/common';
import {
  ApiBadGatewayResponse,
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiUnprocessableEntityResponse,
} from '@nestjs/swagger';
import { ApiResponse } from '../../../shared/dto/api-response.dto.js';
import { BaseResponseDto } from '../../../shared/dto/base-response.dto.js';
import { Claim } from '../../access/enums/claim.enum.js';
import { Read, Write } from '../../access/utils/permission.js';
import { auditActorFromToken } from '../../audit/utils/audit-actor-from-token.js';
import { Permissions } from '../../auth/decorators/permissions.decorator.js';
import { TokenPayload } from '../../auth/decorators/token-payload.decorator.js';
import { TokenPayloadDto } from '../../auth/dto/token-payload.dto.js';
import { ClientBotCreationDto } from '../dto/client-bot-creation.dto.js';
import { ClientBotStateDto } from '../dto/client-bot-state.dto.js';
import { SaveClientBotSettingsDto } from '../dto/save-client-bot-settings.dto.js';
import { ClientBotCreations } from '../services/client-bot-creations.service.js';
import { ClientBotSettingsService } from '../services/client-bot-settings.service.js';
import { ClientBotStateService } from '../services/client-bot-state.service.js';
import { ClientBots } from '../services/client-bots.service.js';

/** «Бот в Telegram» of a business. Only its owner creates, opens and switches off the bot: `Write(BILLING)`. */
@ApiTags('Client bot')
@Controller('brands/:brandId/client-bot')
export class ClientBotController {
  constructor(
    private readonly state: ClientBotStateService,
    private readonly bots: ClientBots,
    private readonly creations: ClientBotCreations,
    private readonly settings: ClientBotSettingsService,
  ) {}

  @Get()
  @Permissions(Read(Claim.BOOKING_CHANNEL))
  @Header('Cache-Control', 'no-store')
  @ApiOperation({ summary: 'The bot of the business and its settings' })
  @ApiOkResponse({ type: ApiResponse(ClientBotStateDto) })
  async find(
    @Param('brandId', ParseUUIDPipe) brandId: string,
  ): Promise<BaseResponseDto<ClientBotStateDto>> {
    return this.answer(brandId);
  }

  @Post('creation')
  @Permissions(Write(Claim.BILLING))
  @ApiOperation({
    summary: 'Make a link that creates a bot in Telegram',
    description: 'Works for this person for 30 minutes; the last one counts.',
  })
  @ApiCreatedResponse({ type: ApiResponse(ClientBotCreationDto) })
  @ApiNotFoundResponse({ description: 'This server has no bots of salons' })
  async create(
    @Param('brandId', ParseUUIDPipe) brandId: string,
    @TokenPayload() user: TokenPayloadDto,
  ): Promise<BaseResponseDto<ClientBotCreationDto>> {
    return BaseResponseDto.success(
      ClientBotCreationDto.from(await this.creations.start(brandId, user.sub)),
    );
  }

  @Put('settings')
  @Permissions(Write(Claim.BOOKING_CHANNEL))
  @ApiOperation({
    summary: 'Change what the bot says and where it books',
    description: 'May come before the bot is created.',
  })
  @ApiOkResponse({ type: ApiResponse(ClientBotStateDto) })
  @ApiUnprocessableEntityResponse({ description: 'CLIENT_BOT_LOGO_INVALID' })
  async save(
    @Param('brandId', ParseUUIDPipe) brandId: string,
    @Body() dto: SaveClientBotSettingsDto,
    @TokenPayload() user: TokenPayloadDto,
  ): Promise<BaseResponseDto<ClientBotStateDto>> {
    await this.settings.save(
      brandId,
      SaveClientBotSettingsDto.toChange(dto),
      auditActorFromToken(user, brandId),
    );
    return this.answer(brandId);
  }

  @Post('activate')
  @Permissions(Write(Claim.BILLING))
  @ApiOperation({
    summary: 'Open the bot to clients',
    description: 'The previous working bot sends its people to the new one.',
  })
  @ApiCreatedResponse({ type: ApiResponse(ClientBotStateDto) })
  @ApiConflictResponse({
    description:
      'CLIENT_BOT_NOT_READY with errorPayload.missing, CLIENT_BOT_BROKEN, CLIENT_BOT_STOPPED: Klendo has stopped this bot or the previous one',
  })
  @ApiNotFoundResponse({ description: 'CLIENT_BOT_NOT_FOUND' })
  async activate(
    @Param('brandId', ParseUUIDPipe) brandId: string,
    @TokenPayload() user: TokenPayloadDto,
  ): Promise<BaseResponseDto<ClientBotStateDto>> {
    await this.bots.activate(brandId, auditActorFromToken(user, brandId));
    return this.answer(brandId);
  }

  @Post('pause')
  @Permissions(Write(Claim.BILLING))
  @ApiOperation({ summary: 'Switch the bot off' })
  @ApiCreatedResponse({ type: ApiResponse(ClientBotStateDto) })
  async pause(
    @Param('brandId', ParseUUIDPipe) brandId: string,
    @TokenPayload() user: TokenPayloadDto,
  ): Promise<BaseResponseDto<ClientBotStateDto>> {
    await this.bots.pause(brandId, auditActorFromToken(user, brandId));
    return this.answer(brandId);
  }

  @Post('bots/:botId/reconnect')
  @Permissions(Write(Claim.BILLING))
  @ApiOperation({ summary: 'Take the current token from Telegram again' })
  @ApiCreatedResponse({ type: ApiResponse(ClientBotStateDto) })
  @ApiConflictResponse({
    description: 'CLIENT_BOT_GONE: the bot was deleted, a new one is needed',
  })
  @ApiBadGatewayResponse({ description: 'TELEGRAM_UNAVAILABLE' })
  async reconnect(
    @Param('brandId', ParseUUIDPipe) brandId: string,
    @Param('botId', ParseUUIDPipe) botId: string,
  ): Promise<BaseResponseDto<ClientBotStateDto>> {
    await this.bots.reconnect(brandId, botId);
    return this.answer(brandId);
  }

  @Post('bots/:botId/rotate-token')
  @Permissions(Write(Claim.BILLING))
  @ApiOperation({
    summary: 'Issue a new token',
    description: 'The old one stops working at once.',
  })
  @ApiCreatedResponse({ type: ApiResponse(ClientBotStateDto) })
  @ApiConflictResponse({ description: 'CLIENT_BOT_GONE' })
  @ApiBadGatewayResponse({ description: 'TELEGRAM_UNAVAILABLE' })
  async rotate(
    @Param('brandId', ParseUUIDPipe) brandId: string,
    @Param('botId', ParseUUIDPipe) botId: string,
    @TokenPayload() user: TokenPayloadDto,
  ): Promise<BaseResponseDto<ClientBotStateDto>> {
    await this.bots.rotateToken(
      brandId,
      botId,
      auditActorFromToken(user, brandId),
    );
    return this.answer(brandId);
  }

  private async answer(
    brandId: string,
  ): Promise<BaseResponseDto<ClientBotStateDto>> {
    return BaseResponseDto.success(
      ClientBotStateDto.from(await this.state.of(brandId)),
    );
  }
}
