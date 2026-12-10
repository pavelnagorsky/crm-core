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
import { AnalyticsBookingsDto } from '../dto/analytics-bookings.dto.js';
import { BookingsReportFactory } from '../factories/bookings-report.factory.js';
import { BookingsReportService } from '../services/bookings-report.service.js';

import { BookingsExportFactory } from '../factories/bookings-export.factory.js';

@ApiTags('Bookings')
@Controller('locations/:locationId/analytics')
export class BookingsReportController {
  constructor(
    private readonly report: BookingsReportService,
    private readonly factory: BookingsReportFactory,
    private readonly exports: BookingsExportFactory,
  ) {}

  @ApiOperation({
    summary: 'Bookings report of the location over a period',
    description:
      'tiles: bookings, completed, cancelled, no-shows and the money lost, each with the previous period. daily: bookings by status per bucket of visit time. channels: bookings by the time they were made (booking page, widget, administrator, master). leadTime: how far ahead visits are booked. cancellations: who cancelled and how many late. noShowClients: up to 5 clients with the most no-shows. With compareWithPrevious=false the previous values are null.',
  })
  @ApiOkResponse({ type: ApiResponse(AnalyticsBookingsDto) })
  @ApiBadRequestResponse({
    description: 'DASHBOARD_CUSTOM_RANGE_REQUIRED or _INVALID',
  })
  @Permissions(Read(Claim.ANALYTICS_LOCATION))
  @Get('bookings')
  async read(
    @Param('locationId', ParseUUIDPipe) locationId: string,
    @Query() dto: DashboardRangeDto,
  ): Promise<BaseResponseDto<AnalyticsBookingsDto>> {
    return BaseResponseDto.success(
      this.factory.build(await this.report.read(locationId, dto)),
    );
  }

  @ApiOperation({
    summary: 'Bookings report of the location over a period as xlsx',
    description:
      'One sheet "Отчёт" with the blocks of the screen: period, headline numbers, bookings by day, channels, lead time, cancellations and the clients who miss visits most. With compareWithPrevious=false the previous period columns are left out.',
  })
  @ApiProduces(XlsxUtils.mimeType)
  @ApiOkResponse({ description: 'xlsx analitika-zapisi-<from>-<to>.xlsx' })
  @ApiBadRequestResponse({
    description: 'DASHBOARD_CUSTOM_RANGE_REQUIRED or _INVALID',
  })
  @Permissions(Read(Claim.ANALYTICS_LOCATION))
  @Get('bookings/export')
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
