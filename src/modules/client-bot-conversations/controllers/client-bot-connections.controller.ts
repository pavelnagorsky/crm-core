import { Controller, Get, Header, Param, ParseUUIDPipe } from '@nestjs/common';
import {
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { ApiResponse } from '../../../shared/dto/api-response.dto.js';
import { BaseResponseDto } from '../../../shared/dto/base-response.dto.js';
import { TokenPayload } from '../../auth/decorators/token-payload.decorator.js';
import { TokenPayloadDto } from '../../auth/dto/token-payload.dto.js';
import { ClientReadAccess } from '../../clients/decorators/client-read-access.decorator.js';
import { ClientBotConnectionDto } from '../dto/client-bot-connection.dto.js';
import { ClientBotConnections } from '../services/client-bot-connections.service.js';

/** A part of the client card, next to its statistics and history: `clients` knows nothing of the bots. */
@ApiTags('Client card')
@Controller('brands/:brandId/clients/:clientId/bot')
export class ClientBotConnectionsController {
  constructor(private readonly connections: ClientBotConnections) {}

  @Get()
  @ClientReadAccess()
  @Header('Cache-Control', 'no-store')
  @ApiOperation({
    summary: 'The chat of a client in the Telegram bot',
    description:
      'Same access as the client card. responseValue is null when the client is not in the bot, and when the reader has no booking:write in a location that sees the chat.',
  })
  @ApiOkResponse({ type: ApiResponse(ClientBotConnectionDto) })
  @ApiNotFoundResponse({ description: 'Client not found in the brand' })
  async find(
    @Param('brandId', ParseUUIDPipe) brandId: string,
    @Param('clientId', ParseUUIDPipe) clientId: string,
    @TokenPayload() reader: TokenPayloadDto,
  ): Promise<BaseResponseDto<ClientBotConnectionDto | null>> {
    const connection = await this.connections.of(brandId, clientId, reader);
    return BaseResponseDto.success(
      connection && ClientBotConnectionDto.from(connection),
    );
  }
}
