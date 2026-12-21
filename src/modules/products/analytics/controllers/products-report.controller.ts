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
import { AnalyticsProductsDto } from '../dto/analytics-products.dto.js';
import { ProductsReportFactory } from '../factories/products-report.factory.js';
import { ProductsReportService } from '../services/products-report.service.js';

@ApiTags('Products')
@Controller('locations/:locationId/analytics')
export class ProductsReportController {
  constructor(
    private readonly report: ProductsReportService,
    private readonly factory: ProductsReportFactory,
  ) {}

  @ApiOperation({
    summary: 'Get the products report',
    description:
      'Products sold at the location over a period. One row per product sold in the period, net of returns: quantity, revenue, profit (null while a line has no cost price), stock now and whether it has reached the reorder level. No comparison.',
  })
  @ApiOkResponse({ type: ApiResponse(AnalyticsProductsDto) })
  @ApiBadRequestResponse({
    description: 'DASHBOARD_CUSTOM_RANGE_REQUIRED or _INVALID',
  })
  @Permissions(Read(Claim.ANALYTICS_LOCATION))
  @Get('products')
  async read(
    @Param('locationId', ParseUUIDPipe) locationId: string,
    @Query() dto: DashboardRangeDto,
  ): Promise<BaseResponseDto<AnalyticsProductsDto>> {
    return BaseResponseDto.success(
      this.factory.build(await this.report.read(locationId, dto)),
    );
  }
}
