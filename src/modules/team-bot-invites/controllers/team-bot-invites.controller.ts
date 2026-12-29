import {
  Body,
  Controller,
  Delete,
  Get,
  Header,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Put,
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
} from '@nestjs/swagger';
import { ApiResponse } from '../../../shared/dto/api-response.dto.js';
import { BaseResponseDto } from '../../../shared/dto/base-response.dto.js';
import { Auth } from '../../auth/decorators/auth.decorator.js';
import { TokenPayload } from '../../auth/decorators/token-payload.decorator.js';
import { TokenPayloadDto } from '../../auth/dto/token-payload.dto.js';
import { InviteDetailsDto } from '../dto/invite-details.dto.js';
import { InviteListDto } from '../dto/invite-list.dto.js';
import { InviteLocationDto } from '../dto/invite-location.dto.js';
import { InvitePlaceDto } from '../dto/invite-place.dto.js';
import { ListInvitesDto } from '../dto/list-invites.dto.js';
import { MarkInviteDto } from '../dto/mark-invite.dto.js';
import { TeamBotInvites } from '../services/team-bot-invites.service.js';

@ApiTags('Telegram bot')
@ApiForbiddenResponse({
  description: 'Sees no clients or not the whole location',
})
@ApiConflictResponse({ description: 'TELEGRAM_BRAND_CLOSED' })
@Controller('telegram/invites')
@Auth()
export class TeamBotInvitesController {
  constructor(private readonly invites: TeamBotInvites) {}

  @ApiOperation({
    summary: 'Clients to invite to the free time of a day',
    description:
      'Whose usual term has come and whose master is free. Those with a booking ahead, banned, opted out of mailings or marked by the team are left out.',
  })
  @ApiOkResponse({ type: ApiResponse(InviteListDto) })
  @Get()
  @Header('Cache-Control', 'no-store')
  async list(
    @Query() { locationId, day, from }: ListInvitesDto,
    @TokenPayload() token: TokenPayloadDto,
  ): Promise<BaseResponseDto<InviteListDto>> {
    return BaseResponseDto.success(
      InviteListDto.from(await this.invites.list(locationId, day, from, token)),
    );
  }

  @ApiOperation({ summary: 'One of them with a ready text' })
  @ApiOkResponse({ type: ApiResponse(InviteDetailsDto) })
  @ApiNotFoundResponse({ description: 'No such client in the business' })
  @Get(':clientId')
  @Header('Cache-Control', 'no-store')
  async details(
    @Param('clientId', ParseUUIDPipe) clientId: string,
    @Query() { locationId, day }: InvitePlaceDto,
    @TokenPayload() token: TokenPayloadDto,
  ): Promise<BaseResponseDto<InviteDetailsDto>> {
    return BaseResponseDto.success(
      InviteDetailsDto.from(
        await this.invites.details(clientId, locationId, day, token),
      ),
    );
  }

  @ApiOperation({ summary: 'Hide the client from the whole team for a while' })
  @ApiNoContentResponse()
  @ApiNotFoundResponse({ description: 'No such client in the business' })
  @Put(':clientId/mark')
  @HttpCode(HttpStatus.NO_CONTENT)
  async mark(
    @Param('clientId', ParseUUIDPipe) clientId: string,
    @Body() { locationId, kind }: MarkInviteDto,
    @TokenPayload() token: TokenPayloadDto,
  ): Promise<void> {
    await this.invites.mark(clientId, locationId, kind, token);
  }

  @ApiOperation({ summary: 'Offer the client again' })
  @ApiNoContentResponse()
  @ApiNotFoundResponse({ description: 'No such client in the business' })
  @Delete(':clientId/mark')
  @HttpCode(HttpStatus.NO_CONTENT)
  async unmark(
    @Param('clientId', ParseUUIDPipe) clientId: string,
    @Query() { locationId }: InviteLocationDto,
    @TokenPayload() token: TokenPayloadDto,
  ): Promise<void> {
    await this.invites.unmark(clientId, locationId, token);
  }
}
