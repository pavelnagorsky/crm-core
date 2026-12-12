import { Controller, Get, Param, ParseUUIDPipe } from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { ApiResponse } from '../../../shared/dto/api-response.dto.js';
import { BaseResponseDto } from '../../../shared/dto/base-response.dto.js';
import { Claim } from '../../access/enums/claim.enum.js';
import { Read } from '../../access/utils/permission.js';
import { Permissions } from '../../auth/decorators/permissions.decorator.js';
import { AnalyticsDataSinceDto } from '../dto/analytics-data-since.dto.js';
import { AnalyticsWeekDto } from '../dto/analytics-week.dto.js';
import { AnalyticsDataSinceService } from '../services/analytics-data-since.service.js';
import { AnalyticsWeekService } from '../services/analytics-week.service.js';

@ApiTags('Dashboard')
@Controller('locations/:locationId/analytics')
export class AnalyticsHistoryController {
  constructor(
    private readonly dataSince: AnalyticsDataSinceService,
    private readonly week: AnalyticsWeekService,
  ) {}

  @ApiOperation({
    summary: 'The first day with data at the location',
    description:
      'The earliest booking (by its visit or creation) or sale. Every report of the location starts on it and compares only with a previous period that starts on or after it.',
  })
  @ApiOkResponse({ type: ApiResponse(AnalyticsDataSinceDto) })
  @Permissions(Read(Claim.ANALYTICS_LOCATION))
  @Get('data-since')
  async readDataSince(
    @Param('locationId', ParseUUIDPipe) locationId: string,
  ): Promise<BaseResponseDto<AnalyticsDataSinceDto>> {
    return BaseResponseDto.success({
      dataSince: await this.dataSince.firstDay(locationId),
    });
  }

  @ApiOperation({
    summary: 'How the current week goes',
    description:
      'Monday to Sunday in the location zone: revenue of each day up to today (completed services, products, loyalty, as in analytics), services of pending and confirmed visits from today on, the usual week (average of up to 4 full weeks before, only weeks with data) and the free minutes of the masters left this week.',
  })
  @ApiOkResponse({ type: ApiResponse(AnalyticsWeekDto) })
  @Permissions(Read(Claim.ANALYTICS_LOCATION))
  @Get('week')
  async readWeek(
    @Param('locationId', ParseUUIDPipe) locationId: string,
  ): Promise<BaseResponseDto<AnalyticsWeekDto>> {
    return BaseResponseDto.success(
      AnalyticsWeekDto.fromWeek(await this.week.read(locationId)),
    );
  }
}
