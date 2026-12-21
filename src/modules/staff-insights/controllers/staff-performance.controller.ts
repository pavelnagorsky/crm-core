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
import { StaffPerformanceRequestDto } from '../dto/staff-performance-request.dto.js';
import { StaffPerformanceResponseDto } from '../dto/staff-performance-response.dto.js';
import { StaffPerformanceService } from '../services/staff-performance.service.js';

@ApiTags('Staff insights')
@Controller()
export class StaffPerformanceController {
  constructor(private readonly performance: StaffPerformanceService) {}

  @ApiOperation({
    summary: 'Get staff performance',
    description:
      'Revenue, visits and repeat clients of staff members. Revenue is the services of the member in completed visits plus the products the member sold. A repeat client had a completed visit with the member before the period. Visits of several members count for each of them.',
  })
  @ApiOkResponse({ type: ApiResponse(StaffPerformanceResponseDto) })
  @ApiBadRequestResponse({ description: 'Invalid or too long period' })
  @Permissions(Read(Claim.ANALYTICS_LOCATION))
  @Get('locations/:locationId/staff-insights/performance')
  async performanceOf(
    @Param('locationId', ParseUUIDPipe) locationId: string,
    @Query() dto: StaffPerformanceRequestDto,
  ): Promise<BaseResponseDto<StaffPerformanceResponseDto>> {
    return BaseResponseDto.success(
      StaffPerformanceResponseDto.fromPerformance(
        await this.performance.get(locationId, {
          from: dto.from,
          to: dto.to,
          staffIds: dto.staffIds,
          compare: dto.compare ?? false,
        }),
      ),
    );
  }
}
