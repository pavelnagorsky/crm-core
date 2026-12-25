import { Controller, Get, Header, Query, UseGuards } from '@nestjs/common';
import {
  ApiForbiddenResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { ApiResponse } from '../../../shared/dto/api-response.dto.js';
import { BaseResponseDto } from '../../../shared/dto/base-response.dto.js';
import { Auth } from '../../auth/decorators/auth.decorator.js';
import { PlatformAdminGuard } from '../../auth/guards/platform-admin.guard.js';
import { AiSpendingRequestDto } from '../dto/ai-spending-request.dto.js';
import { AiSpendingResponseDto } from '../dto/ai-spending-response.dto.js';
import { AiSpendingDto } from '../dto/ai-spending.dto.js';
import { BrandAiSpendingDto } from '../dto/brand-ai-spending.dto.js';
import { AiSpendingReportService } from '../services/ai-spending-report.service.js';

@ApiTags('Billing administration')
@Controller('admin/ai-spending')
@UseGuards(PlatformAdminGuard)
@Auth()
export class AdminAiSpendingController {
  constructor(private readonly spendings: AiSpendingReportService) {}

  @Get()
  @Header('Cache-Control', 'no-store')
  @ApiOperation({
    summary: 'Get what the AI costs in a month',
    description:
      'Requests, tokens and money by brand and feature, months of Minsk.',
  })
  @ApiOkResponse({ type: ApiResponse(AiSpendingResponseDto) })
  @ApiForbiddenResponse({ description: 'Only platform administrators' })
  async spending(
    @Query() { month }: AiSpendingRequestDto,
  ): Promise<BaseResponseDto<AiSpendingResponseDto>> {
    const { total, brands } = await this.spendings.ofMonth(month);
    return BaseResponseDto.success({
      total: AiSpendingDto.of(total),
      brands: brands.map((brand) => BrandAiSpendingDto.ofBrand(brand)),
    });
  }
}
