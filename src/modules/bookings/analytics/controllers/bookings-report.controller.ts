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
import { AnalyticsBookingsDto } from '../dto/analytics-bookings.dto.js';
import { BookingsReportFactory } from '../factories/bookings-report.factory.js';
import { BookingsReportService } from '../services/bookings-report.service.js';

@ApiTags('Bookings')
@Controller('locations/:locationId/analytics')
export class BookingsReportController {
  constructor(
    private readonly report: BookingsReportService,
    private readonly factory: BookingsReportFactory,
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
}
