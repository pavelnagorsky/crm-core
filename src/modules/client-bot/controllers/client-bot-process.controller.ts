import {
  Body,
  Controller,
  Get,
  Header,
  HttpCode,
  HttpStatus,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Post,
  UnprocessableEntityException,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBody,
  ApiConsumes,
  ApiHeader,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { SkipRateLimit } from '../../../shared/decorators/skip-rate-limit.decorator.js';
import { ApiResponseArray } from '../../../shared/dto/api-response-array.dto.js';
import { ApiResponse } from '../../../shared/dto/api-response.dto.js';
import { BaseResponseDto } from '../../../shared/dto/base-response.dto.js';
import { ClientBotAccessDto } from '../dto/client-bot-access.dto.js';
import { ClientBotPhotoDto } from '../dto/client-bot-photo.dto.js';
import { ClientBotToastDto } from '../dto/client-bot-toast.dto.js';
import { ClientBotUpdateDto } from '../dto/client-bot-update.dto.js';
import { ClientBotKeyGuard } from '../guards/client-bot-key.guard.js';
import { ClientBotAccesses } from '../services/client-bot-accesses.service.js';
import { ClientBotPhotos } from '../services/client-bot-photos.service.js';
import { ClientBotUpdates } from '../services/client-bot-updates.service.js';

/**
 * The process of the bots of salons, by its key; closed from outside by nginx. All salons come from one address, so the
 * IP limit of the API is lifted: the process limits every chat itself.
 */
@ApiTags('Client bot process')
@ApiHeader({ name: 'X-Bot-Key', required: true })
@ApiUnauthorizedResponse({ description: 'Wrong key of the process' })
@Controller('client-bot')
@UseGuards(ClientBotKeyGuard)
@SkipRateLimit()
export class ClientBotProcessController {
  constructor(
    private readonly updates: ClientBotUpdates,
    private readonly photos: ClientBotPhotos,
    private readonly accesses: ClientBotAccesses,
  ) {}

  @Post('updates')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'What a person did in a bot',
    description: 'Screens go through the outbox of the process.',
  })
  @ApiOkResponse({ type: ApiResponse(ClientBotToastDto) })
  @ApiNotFoundResponse({ description: 'Unknown bot' })
  async take(
    @Body() dto: ClientBotUpdateDto,
  ): Promise<BaseResponseDto<ClientBotToastDto>> {
    return BaseResponseDto.success(
      ClientBotToastDto.from(
        await this.updates.take(ClientBotUpdateDto.toUpdate(dto)),
      ),
    );
  }

  @Post('photos/:botId')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Keep a photo of a client, before its update' })
  @ApiConsumes('image/jpeg')
  @ApiBody({ schema: { type: 'string', format: 'binary' } })
  @ApiOkResponse({ type: ApiResponse(ClientBotPhotoDto) })
  async photo(
    @Param('botId', ParseUUIDPipe) botId: string,
    @Body() bytes: unknown,
  ): Promise<BaseResponseDto<ClientBotPhotoDto>> {
    // Anything but image/jpeg is not read as bytes.
    if (!Buffer.isBuffer(bytes)) throw new UnprocessableEntityException();
    return BaseResponseDto.success(
      ClientBotPhotoDto.from(await this.photos.save(botId, bytes)),
    );
  }

  @Get('bots/:botId/token')
  @Header('Cache-Control', 'no-store')
  @ApiOperation({ summary: 'The token of a bot' })
  @ApiOkResponse({ type: ApiResponse(ClientBotAccessDto) })
  @ApiNotFoundResponse({ description: 'Unknown or replaced bot' })
  async token(
    @Param('botId', ParseUUIDPipe) botId: string,
  ): Promise<BaseResponseDto<ClientBotAccessDto>> {
    const access = await this.accesses.find(botId);
    if (!access) throw new NotFoundException();
    return BaseResponseDto.success(ClientBotAccessDto.from(access));
  }

  @Get('bots')
  @Header('Cache-Control', 'no-store')
  @ApiOperation({
    summary: 'Every bot with its token',
    description: 'Only on a dev machine, where the process polls Telegram.',
  })
  @ApiOkResponse({ type: ApiResponseArray(ClientBotAccessDto) })
  @ApiNotFoundResponse({ description: 'Not a dev machine' })
  async list(): Promise<BaseResponseDto<ClientBotAccessDto[]>> {
    if (process.env.NODE_ENV === 'production') throw new NotFoundException();
    const accesses = await this.accesses.list();
    return BaseResponseDto.success(accesses.map(ClientBotAccessDto.from));
  }
}
