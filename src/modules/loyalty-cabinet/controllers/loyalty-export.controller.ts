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
import { Claim } from '../../access/enums/claim.enum.js';
import { Read } from '../../access/utils/permission.js';
import { Permissions } from '../../auth/decorators/permissions.decorator.js';
import { DashboardRangeDto } from '../../dashboard/dto/dashboard-range.dto.js';
import { LoyaltyAnalyticsDto } from '../../dashboard/dto/loyalty-analytics.dto.js';
import { LocationLoyaltyAnalyticsService } from '../../dashboard/services/loyalty-analytics.service.js';
import { LOYALTY_EXPIRING_DEFAULT_DAYS } from '../constants/loyalty-cabinet.constants.js';
import { LoyaltyExportFactory } from '../factories/loyalty-export.factory.js';
import { LoyaltyExpiringReadService } from '../services/loyalty-expiring-read.service.js';

@ApiTags('Dashboard')
@Controller('locations/:locationId/analytics/loyalty')
export class LoyaltyExportController {
  constructor(
    private readonly analytics: LocationLoyaltyAnalyticsService,
    private readonly expiring: LoyaltyExpiringReadService,
    private readonly exports: LoyaltyExportFactory,
  ) {}

  @ApiOperation({
    summary: 'Export the loyalty report as XLSX',
    description:
      'Gift certificates and abonements of the location over a period. One sheet with the blocks of the screen: period, headline numbers, movement, redemptions here, weeks, certificates, abonements and every account that expires within 30 days. With compareWithPrevious=false the previous period columns are left out.',
  })
  @ApiProduces(XlsxUtils.mimeType)
  @ApiOkResponse({
    description: 'xlsx analitika-sertifikaty-i-abonementy-<from>-<to>.xlsx',
  })
  @ApiBadRequestResponse({
    description: 'DASHBOARD_CUSTOM_RANGE_REQUIRED or _INVALID',
  })
  @Permissions(Read(Claim.ANALYTICS_LOCATION))
  @Get('export')
  async export(
    @Param('locationId', ParseUUIDPipe) locationId: string,
    @Query() dto: DashboardRangeDto,
    @Res({ passthrough: true }) res: DownloadResponse,
  ): Promise<StreamableFile> {
    const [data, expiring] = await Promise.all([
      this.analytics.read(locationId, dto),
      this.expiring.all(locationId, LOYALTY_EXPIRING_DEFAULT_DAYS),
    ]);
    return xlsxDownload(
      res,
      this.exports.build(
        LoyaltyAnalyticsDto.fromAnalytics(data),
        expiring,
        LOYALTY_EXPIRING_DEFAULT_DAYS,
        data.range,
      ),
    );
  }
}
