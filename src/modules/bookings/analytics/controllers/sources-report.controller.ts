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
import type { DownloadResponse } from '../../../../shared/export/xlsx-download.js';
import { xlsxDownload } from '../../../../shared/export/xlsx-download.js';
import { XlsxUtils } from '../../../../shared/xlsx/xlsx.utils.js';
import { ApiResponse } from '../../../../shared/dto/api-response.dto.js';
import { BaseResponseDto } from '../../../../shared/dto/base-response.dto.js';
import { Claim } from '../../../access/enums/claim.enum.js';
import { Read } from '../../../access/utils/permission.js';
import { Permissions } from '../../../auth/decorators/permissions.decorator.js';
import { DashboardRangeDto } from '../../../dashboard/dto/dashboard-range.dto.js';
import { AnalyticsSourcesDto } from '../dto/analytics-sources.dto.js';
import { SourcesReportFactory } from '../factories/sources-report.factory.js';
import { SourcesReportService } from '../services/sources-report.service.js';

import { SourcesExportFactory } from '../factories/sources-export.factory.js';

@ApiTags('Bookings')
@Controller('locations/:locationId/analytics')
export class SourcesReportController {
  constructor(
    private readonly report: SourcesReportService,
    private readonly factory: SourcesReportFactory,
    private readonly exports: SourcesExportFactory,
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

  @ApiOperation({
    summary: 'Traffic sources report of the location over a period as xlsx',
    description:
      'One sheet "Отчёт" with the blocks of the screen: period, headline numbers, the funnel, sources with the total and the bookings without a tag. With compareWithPrevious=false the previous period columns are left out.',
  })
  @ApiProduces(XlsxUtils.mimeType)
  @ApiOkResponse({ description: 'xlsx analitika-istochniki-<from>-<to>.xlsx' })
  @ApiBadRequestResponse({
    description: 'DASHBOARD_CUSTOM_RANGE_REQUIRED or _INVALID',
  })
  @Permissions(Read(Claim.ANALYTICS_LOCATION))
  @Get('sources/export')
  async export(
    @Param('locationId', ParseUUIDPipe) locationId: string,
    @Query() dto: DashboardRangeDto,
    @Res({ passthrough: true }) res: DownloadResponse,
  ): Promise<StreamableFile> {
    const data = await this.report.read(locationId, dto);
    return xlsxDownload(
      res,
      this.exports.build(this.factory.build(data), data.range),
    );
  }
}
