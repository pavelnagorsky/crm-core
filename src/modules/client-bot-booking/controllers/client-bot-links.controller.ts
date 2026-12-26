import { Body, Controller, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import {
  ApiCreatedResponse,
  ApiNotFoundResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { ApiResponse } from '../../../shared/dto/api-response.dto.js';
import { BaseResponseDto } from '../../../shared/dto/base-response.dto.js';
import { Claim } from '../../access/enums/claim.enum.js';
import { Read } from '../../access/utils/permission.js';
import { Permissions } from '../../auth/decorators/permissions.decorator.js';
import { ClientBotLinkDto } from '../dto/client-bot-link.dto.js';
import { CreateClientBotLinkDto } from '../dto/create-client-bot-link.dto.js';
import { BotLinkTargets } from '../services/bot-link-targets.service.js';

@ApiTags('Client bot')
@Controller('brands/:brandId/client-bot/links')
export class ClientBotLinksController {
  constructor(private readonly targets: BotLinkTargets) {}

  @Post()
  @Permissions(Read(Claim.BOOKING_CHANNEL))
  @ApiOperation({
    summary: 'A link to the bot',
    description: 'The same target always has the same link.',
  })
  @ApiCreatedResponse({ type: ApiResponse(ClientBotLinkDto) })
  @ApiNotFoundResponse({
    description:
      'CLIENT_BOT_NOT_FOUND: no bot is open to clients; otherwise the target is not of this business',
  })
  async create(
    @Param('brandId', ParseUUIDPipe) brandId: string,
    @Body() dto: CreateClientBotLinkDto,
  ): Promise<BaseResponseDto<ClientBotLinkDto>> {
    return BaseResponseDto.success(
      ClientBotLinkDto.from(await this.targets.urlFor(brandId, dto)),
    );
  }
}
