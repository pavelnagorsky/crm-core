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
import { ProductsReportFactory } from '../../../products/analytics/factories/products-report.factory.js';
import { ProductsReportService } from '../../../products/analytics/services/products-report.service.js';
import { AnalyticsServicesDto } from '../dto/analytics-services.dto.js';
import { ServicesReportFactory } from '../factories/services-report.factory.js';
import { ServicesReportService } from '../services/services-report.service.js';

import { CatalogExportFactory } from '../factories/catalog-export.factory.js';

@ApiTags('Services')
@Controller('locations/:locationId/analytics')
export class ServicesReportController {
  constructor(
    private readonly report: ServicesReportService,
    private readonly factory: ServicesReportFactory,
    private readonly exports: CatalogExportFactory,
    private readonly productsReport: ProductsReportService,
    private readonly productsFactory: ProductsReportFactory,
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

  @ApiOperation({
    summary:
      'Services and products report of the location over a period as xlsx',
    description:
      'The «Услуги и товары» tab in one sheet "Отчёт": period, headline numbers, categories, services, services without bookings and products. With compareWithPrevious=false the previous period columns are left out.',
  })
  @ApiProduces(XlsxUtils.mimeType)
  @ApiOkResponse({
    description: 'xlsx analitika-uslugi-i-tovary-<from>-<to>.xlsx',
  })
  @ApiBadRequestResponse({
    description: 'DASHBOARD_CUSTOM_RANGE_REQUIRED or _INVALID',
  })
  @Permissions(Read(Claim.ANALYTICS_LOCATION))
  @Get('catalog/export')
  async export(
    @Param('locationId', ParseUUIDPipe) locationId: string,
    @Query() dto: DashboardRangeDto,
    @Res({ passthrough: true }) res: DownloadResponse,
  ): Promise<StreamableFile> {
    const [services, products] = await Promise.all([
      this.report.read(locationId, dto),
      this.productsReport.read(locationId, dto),
    ]);
    return xlsxDownload(
      res,
      this.exports.build(
        this.factory.build(services),
        this.productsFactory.build(products),
        services.range,
      ),
    );
  }
}
