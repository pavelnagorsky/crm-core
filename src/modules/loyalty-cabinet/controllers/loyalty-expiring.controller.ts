import { Controller, Get, Param, ParseUUIDPipe, Query } from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { ApiResponse } from '../../../shared/dto/api-response.dto.js';
import { BaseResponseDto } from '../../../shared/dto/base-response.dto.js';
import { Claim } from '../../access/enums/claim.enum.js';
import { Read } from '../../access/utils/permission.js';
import { Permissions } from '../../auth/decorators/permissions.decorator.js';
import { ExpiringRequestDto } from '../dto/expiring-request.dto.js';
import { ExpiringResponseDto } from '../dto/expiring-response.dto.js';
import { LoyaltyExpiringReadService } from '../services/loyalty-expiring-read.service.js';

@ApiTags('Dashboard')
@Controller('locations/:locationId/analytics/loyalty')
export class LoyaltyExpiringController {
  constructor(private readonly reads: LoyaltyExpiringReadService) {}

  @ApiOperation({
    summary: 'List expiring certificates and abonements',
    description:
      'Certificates and abonements of the location that end soon. ACTIVE accounts sold at the location with something left and the last valid day within `days` (default 30) from today in the zone of the location, the nearest first. `remind` covers the whole list, not the page: who can be reached by SMS, who was reminded within the last day, and how many have no phone.',
  })
  @ApiOkResponse({ type: ApiResponse(ExpiringResponseDto) })
  @Permissions(Read(Claim.ANALYTICS_LOCATION))
  @Get('expiring')
  async expiring(
    @Param('locationId', ParseUUIDPipe) locationId: string,
    @Query() dto: ExpiringRequestDto,
  ): Promise<BaseResponseDto<ExpiringResponseDto>> {
    return BaseResponseDto.success(await this.reads.list(locationId, dto));
  }
}
