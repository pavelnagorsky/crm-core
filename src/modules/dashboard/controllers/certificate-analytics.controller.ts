import { Controller, Get, Param, ParseUUIDPipe, Query } from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { Claim } from '../../access/enums/claim.enum.js';
import { Read } from '../../access/utils/permission.js';
import { ApiResponse } from '../../../shared/dto/api-response.dto.js';
import { BaseResponseDto } from '../../../shared/dto/base-response.dto.js';
import { Permissions } from '../../auth/decorators/permissions.decorator.js';
import { CertificateAnalyticsDto } from '../dto/certificate-analytics.dto.js';
import { DashboardRangeDto } from '../dto/dashboard-range.dto.js';
import { CertificateAnalyticsService } from '../services/certificate-analytics.service.js';

@ApiTags('Dashboard')
@Controller('locations/:locationId/analytics')
export class CertificateAnalyticsController {
  constructor(private readonly analytics: CertificateAnalyticsService) {}

  @ApiOperation({
    summary: 'Gift certificates of the location over a period',
    description:
      'movement: the certificates sold at this location, wherever they were redeemed (opening, sold, redeemed, expired, voided, closing); redeemedHere: paid by certificates at this location, whoever sold them; money: net cash and card of the location. compareWithPrevious is ignored.',
  })
  @ApiOkResponse({ type: ApiResponse(CertificateAnalyticsDto) })
  @ApiBadRequestResponse({
    description: 'DASHBOARD_CUSTOM_RANGE_REQUIRED or _INVALID',
  })
  @Permissions(Read(Claim.ANALYTICS_LOCATION))
  @Get('certificates')
  async certificates(
    @Param('locationId', ParseUUIDPipe) locationId: string,
    @Query() dto: DashboardRangeDto,
  ): Promise<BaseResponseDto<CertificateAnalyticsDto>> {
    return BaseResponseDto.success(
      CertificateAnalyticsDto.fromAnalytics(
        await this.analytics.read(locationId, dto),
      ),
    );
  }
}
