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
import { DashboardRangeDto } from '../dto/dashboard-range.dto.js';
import { LoyaltyAnalyticsDto } from '../dto/loyalty-analytics.dto.js';
import { LocationLoyaltyAnalyticsService } from '../services/loyalty-analytics.service.js';

@ApiTags('Dashboard')
@Controller('locations/:locationId/analytics')
export class LoyaltyAnalyticsController {
  constructor(private readonly analytics: LocationLoyaltyAnalyticsService) {}

  @ApiOperation({
    summary: 'Gift certificates and abonements of the location over a period',
    description:
      'movement: certificates and abonements sold at this location, wherever they were redeemed (opening, sold, redeemed, expired, voided, closing), by kind and in total; abonements in money by value; redeemedHere: paid by certificates and visits taken from abonements at this location, whoever sold them; money: net cash and card of the location. compareWithPrevious is ignored.',
  })
  @ApiOkResponse({ type: ApiResponse(LoyaltyAnalyticsDto) })
  @ApiBadRequestResponse({
    description: 'DASHBOARD_CUSTOM_RANGE_REQUIRED or _INVALID',
  })
  @Permissions(Read(Claim.ANALYTICS_LOCATION))
  @Get('loyalty')
  async loyalty(
    @Param('locationId', ParseUUIDPipe) locationId: string,
    @Query() dto: DashboardRangeDto,
  ): Promise<BaseResponseDto<LoyaltyAnalyticsDto>> {
    return BaseResponseDto.success(
      LoyaltyAnalyticsDto.fromAnalytics(
        await this.analytics.read(locationId, dto),
      ),
    );
  }
}
