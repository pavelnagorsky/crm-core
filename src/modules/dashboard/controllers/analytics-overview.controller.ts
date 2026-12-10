import {
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Query,
  Res,
  StreamableFile,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiOkResponse,
  ApiOperation,
  ApiProduces,
  ApiTags,
} from '@nestjs/swagger';
import { ApiResponse } from '../../../shared/dto/api-response.dto.js';
import { BaseResponseDto } from '../../../shared/dto/base-response.dto.js';
import { Claim } from '../../access/enums/claim.enum.js';
import { Read } from '../../access/utils/permission.js';
import { Permissions } from '../../auth/decorators/permissions.decorator.js';
import type { DownloadResponse } from '../../../shared/export/xlsx-download.js';
import { xlsxDownload } from '../../../shared/export/xlsx-download.js';
import { XlsxUtils } from '../../../shared/xlsx/xlsx.utils.js';
import { AnalyticsOverviewDto } from '../dto/analytics-overview.dto.js';
import { DashboardRangeDto } from '../dto/dashboard-range.dto.js';
import { AnalyticsOverviewExportFactory } from '../factories/analytics-overview-export.factory.js';
import { AnalyticsOverviewFactory } from '../factories/analytics-overview.factory.js';
import { AnalyticsOverviewService } from '../services/analytics-overview.service.js';

@ApiTags('Dashboard')
@Controller('locations/:locationId/analytics')
export class AnalyticsOverviewController {
  constructor(
    private readonly overview: AnalyticsOverviewService,
    private readonly factory: AnalyticsOverviewFactory,
    private readonly exports: AnalyticsOverviewExportFactory,
  ) {}

  @ApiOperation({
    summary: 'Overview of the location over a period',
    description:
      'kpis: revenue, completed visits, average check, occupancy and repeat visits, each with the previous period and a series per bucket. bookings: counts by status and the price of cancelled and no-show bookings. revenueByKind: services, products, certificates and abonements. occupancyHeatmap: occupancy by weekday and hour. Revenue is completed services plus product sales plus the loyalty adjustment. With compareWithPrevious=false the previous values are null.',
  })
  @ApiOkResponse({ type: ApiResponse(AnalyticsOverviewDto) })
  @ApiBadRequestResponse({
    description: 'DASHBOARD_CUSTOM_RANGE_REQUIRED or _INVALID',
  })
  @Permissions(Read(Claim.ANALYTICS_LOCATION))
  @Get('overview')
  async read(
    @Param('locationId', ParseUUIDPipe) locationId: string,
    @Query() dto: DashboardRangeDto,
  ): Promise<BaseResponseDto<AnalyticsOverviewDto>> {
    return BaseResponseDto.success(
      this.factory.build(await this.overview.read(locationId, dto)),
    );
  }

  @ApiOperation({
    summary: 'The overview of the location over a period as xlsx',
    description:
      'One sheet "Отчёт" with the blocks of the screen: period, headline numbers, bookings, revenue by kind and the occupancy heatmap. With compareWithPrevious=false the previous period columns are left out.',
  })
  @ApiProduces(XlsxUtils.mimeType)
  @ApiOkResponse({ description: 'xlsx analitika-obzor-<from>-<to>.xlsx' })
  @ApiBadRequestResponse({
    description: 'DASHBOARD_CUSTOM_RANGE_REQUIRED or _INVALID',
  })
  @Permissions(Read(Claim.ANALYTICS_LOCATION))
  @Get('overview/export')
  async export(
    @Param('locationId', ParseUUIDPipe) locationId: string,
    @Query() dto: DashboardRangeDto,
    @Res({ passthrough: true })
    res: DownloadResponse,
  ): Promise<StreamableFile> {
    const data = await this.overview.read(locationId, dto);
    return xlsxDownload(
      res,
      this.exports.build(this.factory.build(data), data.range),
    );
  }
}
