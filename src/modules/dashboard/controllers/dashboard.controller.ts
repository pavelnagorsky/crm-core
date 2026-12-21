import {
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Query,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { Claim } from '../../access/enums/claim.enum.js';
import { Read } from '../../access/utils/permission.js';
import { ApiResponse } from '../../../shared/dto/api-response.dto.js';
import { BaseResponseDto } from '../../../shared/dto/base-response.dto.js';
import { Permissions } from '../../auth/decorators/permissions.decorator.js';
import { FinanceSummaryRequestDto } from '../dto/finance-summary-request.dto.js';
import { FinanceSummaryResponseDto } from '../dto/finance-summary-response.dto.js';
import { FinanceSummaryService } from '../services/finance-summary.service.js';

@ApiTags('Dashboard')
@Controller('locations/:locationId/dashboard')
export class DashboardController {
  constructor(
    private readonly financeSummary: FinanceSummaryService,
  ) {}

  @ApiOperation({
    summary: 'Get the finance summary',
    description:
      'Money of a period by payment method. Days are inclusive in the location timezone. money contains payments minus refunds whose money changed hands in the period (occurredAt), per method. refunds contains the refunds already subtracted. The whole location is included, with no staff filter.',
  })
  @ApiOkResponse({ type: ApiResponse(FinanceSummaryResponseDto) })
  @ApiBadRequestResponse({
    description:
      'DASHBOARD_CUSTOM_RANGE_INVALID: from after to. FINANCE_SUMMARY_RANGE_TOO_LONG: more than 62 days',
  })
  @Permissions(Read(Claim.ANALYTICS_LOCATION))
  @Get('finance-summary')
  async getFinanceSummary(
    @Param('locationId', ParseUUIDPipe) locationId: string,
    @Query() dto: FinanceSummaryRequestDto,
  ): Promise<BaseResponseDto<FinanceSummaryResponseDto>> {
    return BaseResponseDto.success(
      FinanceSummaryResponseDto.fromSummary(
        await this.financeSummary.summary(locationId, dto),
      ),
    );
  }
}
