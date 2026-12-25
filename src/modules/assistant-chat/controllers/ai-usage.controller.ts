import { Controller, Get, Header, Param, ParseUUIDPipe } from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { ApiResponse } from '../../../shared/dto/api-response.dto.js';
import { BaseResponseDto } from '../../../shared/dto/base-response.dto.js';
import { Claim } from '../../access/enums/claim.enum.js';
import { Read } from '../../access/utils/permission.js';
import { Auth } from '../../auth/decorators/auth.decorator.js';
import { Permissions } from '../../auth/decorators/permissions.decorator.js';
import { BrandAiUsageResponseDto } from '../dto/brand-ai-usage-response.dto.js';
import { AssistantUsageService } from '../services/assistant-usage.service.js';

@ApiTags('Subscription')
@Controller('brands/:brandId/ai-usage')
@Auth()
export class AiUsageController {
  constructor(private readonly usage: AssistantUsageService) {}

  @Get()
  @Header('Cache-Control', 'no-store')
  @Permissions(Read(Claim.BILLING))
  @ApiOperation({
    summary: 'Get the use of the AI by a brand',
    description:
      'By feature: how many requests are used and by whom. The questions themselves are not shown.',
  })
  @ApiOkResponse({ type: ApiResponse(BrandAiUsageResponseDto) })
  async find(
    @Param('brandId', ParseUUIDPipe) brandId: string,
  ): Promise<BaseResponseDto<BrandAiUsageResponseDto>> {
    return BaseResponseDto.success({
      features: [await this.usage.ofBrand(brandId)],
    });
  }
}
