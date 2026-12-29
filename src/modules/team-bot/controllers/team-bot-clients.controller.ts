import {
  Body,
  Controller,
  Get,
  Header,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
} from '@nestjs/common';
import {
  ApiConflictResponse,
  ApiForbiddenResponse,
  ApiNoContentResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiTooManyRequestsResponse,
} from '@nestjs/swagger';
import { ApiResponse } from '../../../shared/dto/api-response.dto.js';
import { BaseResponseDto } from '../../../shared/dto/base-response.dto.js';
import { Auth } from '../../auth/decorators/auth.decorator.js';
import { TokenPayload } from '../../auth/decorators/token-payload.decorator.js';
import { TokenPayloadDto } from '../../auth/dto/token-payload.dto.js';
import { FindTeamBotClientsDto } from '../dto/find-team-bot-clients.dto.js';
import { OpenClientCardDto } from '../dto/open-client-card.dto.js';
import { TeamBotFoundDto } from '../dto/team-bot-found.dto.js';
import { TeamBotClientsService } from '../services/team-bot-clients.service.js';

@ApiTags('Telegram bot')
@Controller('telegram/clients')
@Auth()
export class TeamBotClientsController {
  constructor(private readonly clients: TeamBotClientsService) {}

  @ApiOperation({
    summary: 'Find a client by what was typed in the chat',
    description:
      'A number the person may not see is found only by its last four digits or whole.',
  })
  @ApiOkResponse({ type: ApiResponse(TeamBotFoundDto) })
  @ApiForbiddenResponse({ description: 'No access to clients of the business' })
  @ApiConflictResponse({ description: 'TELEGRAM_BRAND_CLOSED' })
  @ApiTooManyRequestsResponse({ description: 'TOO_MANY_REQUESTS: for a day' })
  @Get()
  @Header('Cache-Control', 'no-store')
  async find(
    @Query() dto: FindTeamBotClientsDto,
    @TokenPayload() token: TokenPayloadDto,
  ): Promise<BaseResponseDto<TeamBotFoundDto>> {
    return BaseResponseDto.success(
      await this.clients.find(dto.brandId, dto.query, token),
    );
  }

  @ApiOperation({
    summary: 'Open a client in the chat',
    description: 'The card comes through the outbox of the bot.',
  })
  @ApiNoContentResponse()
  @ApiForbiddenResponse({ description: 'No access to clients of the business' })
  @ApiNotFoundResponse({
    description: 'No such client, or TELEGRAM_NOT_CONNECTED',
  })
  @ApiConflictResponse({ description: 'TELEGRAM_BRAND_CLOSED' })
  @Post(':id/open')
  @HttpCode(HttpStatus.NO_CONTENT)
  async open(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: OpenClientCardDto,
    @TokenPayload() token: TokenPayloadDto,
  ): Promise<void> {
    await this.clients.open(id, dto, token);
  }
}
