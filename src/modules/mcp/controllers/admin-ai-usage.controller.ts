import { Controller, Get, UseGuards } from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { BaseResponseDto } from '../../../shared/dto/base-response.dto.js';
import { ApiResponse } from '../../../shared/dto/api-response.dto.js';
import { AiUsageService } from '../../assistant-tools/services/ai-usage.service.js';
import { Auth } from '../../auth/decorators/auth.decorator.js';
import { PlatformAdminGuard } from '../../auth/guards/platform-admin.guard.js';
import { OAuthConnectionsFacade } from '../../oauth-server/services/oauth-connections.facade.js';
import { AiUsageResponseDto } from '../dto/ai-usage-response.dto.js';

/** Statistics of AI agents in salons for the admin page «ИИ-агенты». */
@ApiTags('AI agents administration')
@Controller('admin/ai-usage')
@UseGuards(PlatformAdminGuard)
@Auth()
export class AdminAiUsageController {
  constructor(
    private readonly usage: AiUsageService,
    private readonly connections: OAuthConnectionsFacade,
  ) {}

  @Get()
  @ApiOperation({
    summary: 'AI agents in salons for the last 30 days',
    description:
      'Brands with a working connection now, brands with calls in 7 days, calls by program and by tool from the ' +
      'daily totals (today is counted tomorrow). Platform admin connections are not counted.',
  })
  @ApiOkResponse({ type: ApiResponse(AiUsageResponseDto) })
  async stats(): Promise<BaseResponseDto<AiUsageResponseDto>> {
    const now = new Date();
    const [stats, connectedBrands] = await Promise.all([
      this.usage.stats(now),
      this.connections.countBrandsWithLiveConnection(now),
    ]);
    return BaseResponseDto.success(
      AiUsageResponseDto.from(stats, connectedBrands),
    );
  }
}
