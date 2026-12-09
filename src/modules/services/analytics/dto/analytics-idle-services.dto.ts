import { ApiProperty } from '@nestjs/swagger';
import { AnalyticsIdleServiceDto } from './analytics-idle-service.dto.js';

export class AnalyticsIdleServicesDto {
  @ApiProperty({ type: Number, description: 'Days of the period' })
  days: number;

  @ApiProperty({ type: () => [AnalyticsIdleServiceDto], description: 'Active services nobody booked in the period' })
  services: AnalyticsIdleServiceDto[];
}
