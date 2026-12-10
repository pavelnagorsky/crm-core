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
import { AnalyticsClientsDto } from '../dto/analytics-clients.dto.js';
import { ClientsReportFactory } from '../factories/clients-report.factory.js';
import { ClientsReportService } from '../services/clients-report.service.js';

import { ClientsExportFactory } from '../factories/clients-export.factory.js';

@ApiTags('Clients')
@Controller('locations/:locationId/analytics')
export class ClientsReportController {
  constructor(
    private readonly report: ClientsReportService,
    private readonly factory: ClientsReportFactory,
    private readonly exports: ClientsExportFactory,
  ) {}

  @ApiOperation({
    summary: 'Clients report of the location over a period',
    description:
      "tiles: clients, new, returning, share of last period's new clients who came again within 60 days, and the average days between visits. series: new and returning clients per bucket. cohorts: new clients of the last 5 months and the share who came again within 30, 60 and 90 days (null while the window is open). topClients: up to 5 by amount. A client is new on their first completed visit in the brand. With compareWithPrevious=false the previous values are null.",
  })
  @ApiOkResponse({ type: ApiResponse(AnalyticsClientsDto) })
  @ApiBadRequestResponse({
    description: 'DASHBOARD_CUSTOM_RANGE_REQUIRED or _INVALID',
  })
  @Permissions(Read(Claim.ANALYTICS_LOCATION))
  @Get('clients')
  async read(
    @Param('locationId', ParseUUIDPipe) locationId: string,
    @Query() dto: DashboardRangeDto,
  ): Promise<BaseResponseDto<AnalyticsClientsDto>> {
    return BaseResponseDto.success(
      this.factory.build(await this.report.read(locationId, dto)),
    );
  }

  @ApiOperation({
    summary: 'Clients report of the location over a period as xlsx',
    description:
      'One sheet "Отчёт" with the blocks of the screen: period, headline numbers, new and returning clients, returns after the first visit and the top clients. With compareWithPrevious=false the previous period columns are left out.',
  })
  @ApiProduces(XlsxUtils.mimeType)
  @ApiOkResponse({ description: 'xlsx analitika-klienty-<from>-<to>.xlsx' })
  @ApiBadRequestResponse({
    description: 'DASHBOARD_CUSTOM_RANGE_REQUIRED or _INVALID',
  })
  @Permissions(Read(Claim.ANALYTICS_LOCATION))
  @Get('clients/export')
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
