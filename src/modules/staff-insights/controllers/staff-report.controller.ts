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
import type { DownloadResponse } from '../../../shared/export/xlsx-download.js';
import { xlsxDownload } from '../../../shared/export/xlsx-download.js';
import { XlsxUtils } from '../../../shared/xlsx/xlsx.utils.js';
import { ApiResponse } from '../../../shared/dto/api-response.dto.js';
import { BaseResponseDto } from '../../../shared/dto/base-response.dto.js';
import { Claim } from '../../access/enums/claim.enum.js';
import { Read } from '../../access/utils/permission.js';
import { Permissions } from '../../auth/decorators/permissions.decorator.js';
import { DashboardRangeDto } from '../../dashboard/dto/dashboard-range.dto.js';
import { AnalyticsStaffDto } from '../dto/analytics-staff.dto.js';
import { StaffReportFactory } from '../factories/staff-report.factory.js';
import { StaffReportService } from '../services/staff-report.service.js';

import { StaffExportFactory } from '../factories/staff-export.factory.js';

@ApiTags('Staff insights')
@Controller('locations/:locationId/analytics')
export class StaffReportController {
  constructor(
    private readonly report: StaffReportService,
    private readonly factory: StaffReportFactory,
    private readonly exports: StaffExportFactory,
  ) {}

  @ApiOperation({
    summary: 'Staff report of the location over a period',
    description:
      'tiles: occupancy, repeat clients, new clients, rating and cancel/no-show share. rows: one per master with revenue, visits, load, clients, cancellations and rating. totals: the salon line; revenue is the rows plus the part that belongs to no master. weeklyLoad: occupancy by week per master and for the salon. revenueMix: the top services and product sales of each master. A visit with several masters counts for each of them. With compareWithPrevious=false the previous values are null.',
  })
  @ApiOkResponse({ type: ApiResponse(AnalyticsStaffDto) })
  @ApiBadRequestResponse({
    description: 'DASHBOARD_CUSTOM_RANGE_REQUIRED or _INVALID',
  })
  @Permissions(Read(Claim.ANALYTICS_LOCATION))
  @Get('staff')
  async read(
    @Param('locationId', ParseUUIDPipe) locationId: string,
    @Query() dto: DashboardRangeDto,
  ): Promise<BaseResponseDto<AnalyticsStaffDto>> {
    return BaseResponseDto.success(
      this.factory.build(await this.report.read(locationId, dto)),
    );
  }

  @ApiOperation({
    summary: 'Staff report of the location over a period as xlsx',
    description:
      'One sheet "Отчёт" with the blocks of the screen: period, headline numbers, the masters with the total, occupancy by week and what makes the revenue of each master. With compareWithPrevious=false the previous period columns are left out.',
  })
  @ApiProduces(XlsxUtils.mimeType)
  @ApiOkResponse({ description: 'xlsx analitika-mastera-<from>-<to>.xlsx' })
  @ApiBadRequestResponse({
    description: 'DASHBOARD_CUSTOM_RANGE_REQUIRED or _INVALID',
  })
  @Permissions(Read(Claim.ANALYTICS_LOCATION))
  @Get('staff/export')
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
