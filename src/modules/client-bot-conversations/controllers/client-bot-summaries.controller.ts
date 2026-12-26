import { Controller, Get, Header, Param, ParseUUIDPipe } from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { ApiResponse } from '../../../shared/dto/api-response.dto.js';
import { BaseResponseDto } from '../../../shared/dto/base-response.dto.js';
import { Claim } from '../../access/enums/claim.enum.js';
import { Read } from '../../access/utils/permission.js';
import { Permissions } from '../../auth/decorators/permissions.decorator.js';
import { ClientBotSummaryDto } from '../dto/client-bot-summary.dto.js';
import { ClientBotSummaries } from '../services/client-bot-summaries.service.js';

@ApiTags('Client bot')
@Controller('brands/:brandId/client-bot/summary')
export class ClientBotSummariesController {
  constructor(private readonly summaries: ClientBotSummaries) {}

  @Get()
  @Permissions(Read(Claim.BOOKING_CHANNEL))
  @Header('Cache-Control', 'no-store')
  @ApiOperation({ summary: 'What the bot has done for 30 days' })
  @ApiOkResponse({ type: ApiResponse(ClientBotSummaryDto) })
  async find(
    @Param('brandId', ParseUUIDPipe) brandId: string,
  ): Promise<BaseResponseDto<ClientBotSummaryDto>> {
    return BaseResponseDto.success(
      ClientBotSummaryDto.from(await this.summaries.of(brandId)),
    );
  }
}
