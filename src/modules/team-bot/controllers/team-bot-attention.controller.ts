import { Body, Controller, Get, Header, Post, Query } from '@nestjs/common';
import {
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiForbiddenResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { ApiResponseArray } from '../../../shared/dto/api-response-array.dto.js';
import { ApiResponse } from '../../../shared/dto/api-response.dto.js';
import { BaseResponseDto } from '../../../shared/dto/base-response.dto.js';
import { Auth } from '../../auth/decorators/auth.decorator.js';
import { TokenPayload } from '../../auth/decorators/token-payload.decorator.js';
import { TokenPayloadDto } from '../../auth/dto/token-payload.dto.js';
import { SendAttentionCardsDto } from '../dto/send-attention-cards.dto.js';
import { SentAttentionCardsDto } from '../dto/sent-attention-cards.dto.js';
import { TeamBotAttentionDto } from '../dto/team-bot-attention.dto.js';
import { TeamBotBrandDto } from '../dto/team-bot-brand.dto.js';
import { TeamBotAttentionService } from '../services/team-bot-attention.service.js';

@ApiTags('Telegram bot')
@Controller('telegram/attention')
@Auth()
export class TeamBotAttentionController {
  constructor(private readonly attention: TeamBotAttentionService) {}

  @ApiOperation({
    summary: 'Count the requests and questions that wait for the person',
    description: 'Only locations where something waits.',
  })
  @ApiOkResponse({ type: ApiResponseArray(TeamBotAttentionDto) })
  @ApiConflictResponse({ description: 'TELEGRAM_BRAND_CLOSED' })
  @Get()
  @Header('Cache-Control', 'no-store')
  async read(
    @Query() { brandId }: TeamBotBrandDto,
    @TokenPayload() token: TokenPayloadDto,
  ): Promise<BaseResponseDto<TeamBotAttentionDto[]>> {
    return BaseResponseDto.success(await this.attention.read(brandId, token));
  }

  @ApiOperation({
    summary: 'Send exactly those requests or questions as cards',
  })
  @ApiCreatedResponse({ type: ApiResponse(SentAttentionCardsDto) })
  @ApiForbiddenResponse({ description: 'No right to answer them' })
  @ApiNotFoundResponse({ description: 'TELEGRAM_NOT_CONNECTED' })
  @ApiConflictResponse({ description: 'TELEGRAM_BRAND_CLOSED' })
  @Post('cards')
  async send(
    @Body() { locationId, kind }: SendAttentionCardsDto,
    @TokenPayload() token: TokenPayloadDto,
  ): Promise<BaseResponseDto<SentAttentionCardsDto>> {
    return BaseResponseDto.success({
      count: await this.attention.send(locationId, kind, token),
    });
  }
}
