import { ApiProperty } from '@nestjs/swagger';
import { AnalyticsLeadTimeBucketDto } from './analytics-lead-time-bucket.dto.js';

export class AnalyticsLeadTimeDto {
  @ApiProperty({ type: Number, description: 'Average calendar days from the booking to the visit, one decimal' })
  avgDays: number;

  @ApiProperty({ type: [AnalyticsLeadTimeBucketDto], description: 'Same day, 1-2 days, 3-7 days, over 7 days' })
  buckets: AnalyticsLeadTimeBucketDto[];
}
