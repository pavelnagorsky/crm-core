import { ApiProperty } from '@nestjs/swagger';
import { LeadTimeBucket } from '../../enums/lead-time-bucket.enum.js';

export class AnalyticsLeadTimeBucketDto {
  @ApiProperty({ enum: LeadTimeBucket })
  bucket: LeadTimeBucket;

  @ApiProperty({ type: Number })
  count: number;

  @ApiProperty({ type: Number, description: 'Share of the visits of the period, percent' })
  sharePct: number;

  @ApiProperty({ type: Number, description: 'Share of this bucket\'s bookings that were cancelled, percent' })
  cancelPct: number;
}
