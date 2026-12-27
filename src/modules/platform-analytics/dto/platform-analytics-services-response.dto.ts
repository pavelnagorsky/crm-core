import { ApiProperty } from '@nestjs/swagger';
import { PaginationResponseDto } from '../../../shared/dto/pagination-response.dto.js';
import { ServicesSnapshot } from '../interfaces/services-snapshot.interface.js';
import { PlatformAnalyticsPeriodDto } from './platform-analytics-period.dto.js';
import { PlatformAnalyticsServiceDto } from './platform-analytics-service.dto.js';

export class PlatformAnalyticsServicesResponseDto extends PaginationResponseDto {
  @ApiProperty({ type: () => PlatformAnalyticsPeriodDto })
  period: PlatformAnalyticsPeriodDto;

  @ApiProperty({ type: () => PlatformAnalyticsServiceDto, isArray: true })
  items: PlatformAnalyticsServiceDto[];

  constructor(
    { range, services }: ServicesSnapshot,
    page: number,
    pageSize: number,
  ) {
    super(page, pageSize, services.length);
    this.period = PlatformAnalyticsPeriodDto.fromRange(range);
    this.items = services
      .slice((page - 1) * pageSize, page * pageSize)
      .map((service) => PlatformAnalyticsServiceDto.fromService(service));
  }
}
