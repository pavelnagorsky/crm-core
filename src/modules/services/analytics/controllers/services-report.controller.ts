import { Controller, Get, Param, ParseUUIDPipe, Query } from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { ApiResponse } from '../../../../shared/dto/api-response.dto.js';
import { BaseResponseDto } from '../../../../shared/dto/base-response.dto.js';
import { Claim } from '../../../access/enums/claim.enum.js';
import { Read } from '../../../access/utils/permission.js';
import { Permissions } from '../../../auth/decorators/permissions.decorator.js';
import { DashboardRangeDto } from '../../../dashboard/dto/dashboard-range.dto.js';
import { AnalyticsServicesDto } from '../dto/analytics-services.dto.js';
import { ServicesReportFactory } from '../factories/services-report.factory.js';
import { ServicesReportService } from '../services/services-report.service.js';

@ApiTags('Services')
@Controller('locations/:locationId/analytics')
export class ServicesReportController {
  constructor(
    private readonly report: ServicesReportService,
    private readonly factory: ServicesReportFactory,
  ) {}

  @ApiOperation({
    summary: 'Services report of the location over a period',
    description:
      'tiles: services revenue, visits, average price and the products sold. categories: revenue by category with its share. services: revenue, count, average price, change and share of discounted visits. idle: active services nobody booked in the period. Counts completed visits. With compareWithPrevious=false the changes are null.',
  })
  @ApiOkResponse({ type: ApiResponse(AnalyticsServicesDto) })
  @ApiBadRequestResponse({
    description: 'DASHBOARD_CUSTOM_RANGE_REQUIRED or _INVALID',
  })
  @Permissions(Read(Claim.ANALYTICS_LOCATION))
  @Get('services')
  async read(
    @Param('locationId', ParseUUIDPipe) locationId: string,
    @Query() dto: DashboardRangeDto,
  ): Promise<BaseResponseDto<AnalyticsServicesDto>> {
    return BaseResponseDto.success(
      this.factory.build(await this.report.read(locationId, dto)),
    );
  }
}
