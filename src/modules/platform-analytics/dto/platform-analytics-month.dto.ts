import { ApiProperty } from '@nestjs/swagger';
import { PlatformAnalyticsReceivedDto } from './platform-analytics-received.dto.js';

export class PlatformAnalyticsMonthDto {
  @ApiProperty({
    example: '2026-12',
    description: 'Only its days inside the period count',
  })
  month: string;

  @ApiProperty({
    type: () => PlatformAnalyticsReceivedDto,
    isArray: true,
    description: 'An entry for each currency; empty: nothing came',
  })
  received: PlatformAnalyticsReceivedDto[];
}
