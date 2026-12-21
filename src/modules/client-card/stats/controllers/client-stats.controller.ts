import { Controller, Get, Param, ParseUUIDPipe, Query } from '@nestjs/common';
import {
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { ApiResponse } from '../../../../shared/dto/api-response.dto.js';
import { BaseResponseDto } from '../../../../shared/dto/base-response.dto.js';
import { TokenPayload } from '../../../auth/decorators/token-payload.decorator.js';
import { TokenPayloadDto } from '../../../auth/dto/token-payload.dto.js';
import { ClientReadAccess } from '../../../clients/decorators/client-read-access.decorator.js';
import { ClientStatsRequestDto } from '../dto/client-stats-request.dto.js';
import { ClientStatsResponseDto } from '../dto/client-stats-response.dto.js';
import { ClientStatsService } from '../services/client-stats.service.js';

@ApiTags('Clients')
@Controller('brands/:brandId/clients/:clientId')
export class ClientStatsController {
  constructor(private readonly stats: ClientStatsService) {}

  @ApiOperation({
    summary: 'Get the statistics of a client',
    description:
      'Visits, reviews, the next booking, money, 12 months and tops across all active locations of the brand. Same access as the client card: client:read on the brand, or booking:write / booking.own:write in one of its locations. Without client:read money, monthly and top are null, and so is nextBooking.total. The timezone cuts the months and the visit days.',
  })
  @ApiOkResponse({ type: ApiResponse(ClientStatsResponseDto) })
  @ApiNotFoundResponse({ description: 'Client not found in the brand' })
  @ClientReadAccess()
  @Get('stats')
  async getStats(
    @Param('brandId', ParseUUIDPipe) brandId: string,
    @Param('clientId', ParseUUIDPipe) clientId: string,
    @Query() dto: ClientStatsRequestDto,
    @TokenPayload() token: TokenPayloadDto,
  ): Promise<BaseResponseDto<ClientStatsResponseDto>> {
    const stats = await this.stats.getStats(
      brandId,
      clientId,
      token,
      dto.timezone,
    );
    return BaseResponseDto.success(ClientStatsResponseDto.fromStats(stats));
  }
}
