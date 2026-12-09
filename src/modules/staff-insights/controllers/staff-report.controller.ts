import { Controller, Get, Param, ParseUUIDPipe, Query } from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { ApiResponse } from '../../../shared/dto/api-response.dto.js';
import { BaseResponseDto } from '../../../shared/dto/base-response.dto.js';
import { Claim } from '../../access/enums/claim.enum.js';
import { Read } from '../../access/utils/permission.js';
import { Permissions } from '../../auth/decorators/permissions.decorator.js';
import { DashboardRangeDto } from '../../dashboard/dto/dashboard-range.dto.js';
import { AnalyticsStaffDto } from '../dto/analytics-staff.dto.js';
import { StaffReportFactory } from '../factories/staff-report.factory.js';
import { StaffReportService } from '../services/staff-report.service.js';

@ApiTags('Staff insights')
@Controller('locations/:locationId/analytics')
export class StaffReportController {
  constructor(
    private readonly report: StaffReportService,
    private readonly factory: StaffReportFactory,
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
}
