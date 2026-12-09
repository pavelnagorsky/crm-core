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
import { AnalyticsSourcesDto } from '../dto/analytics-sources.dto.js';
import { SourcesReportFactory } from '../factories/sources-report.factory.js';
import { SourcesReportService } from '../services/sources-report.service.js';

@ApiTags('Bookings')
@Controller('locations/:locationId/analytics')
export class SourcesReportController {
  constructor(
    private readonly report: SourcesReportService,
    private readonly factory: SourcesReportFactory,
  ) {}

  @ApiOperation({
    summary: 'Booking sources report of the location over a period',
    description:
      'tiles: views, online bookings, visits that came, new clients and online revenue. funnel: from the page view to the visit; the select steps have no count until the page reports them. sources: one row per source by revenue; conversionPct is null when there are fewer views than bookings. Bookings are counted by when they were made. With compareWithPrevious=false the previous values are null.',
  })
  @ApiOkResponse({ type: ApiResponse(AnalyticsSourcesDto) })
  @ApiBadRequestResponse({
    description: 'DASHBOARD_CUSTOM_RANGE_REQUIRED or _INVALID',
  })
  @Permissions(Read(Claim.ANALYTICS_LOCATION))
  @Get('sources')
  async read(
    @Param('locationId', ParseUUIDPipe) locationId: string,
    @Query() dto: DashboardRangeDto,
  ): Promise<BaseResponseDto<AnalyticsSourcesDto>> {
    return BaseResponseDto.success(
      this.factory.build(await this.report.read(locationId, dto)),
    );
  }
}
