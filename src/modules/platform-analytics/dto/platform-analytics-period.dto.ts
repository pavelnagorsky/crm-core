import { ApiProperty } from '@nestjs/swagger';
import { AnalyticsPeriod } from '../enums/analytics-period.enum.js';
import { AnalyticsRange } from '../interfaces/analytics-range.interface.js';

export class PlatformAnalyticsPeriodDto {
  @ApiProperty({ enum: AnalyticsPeriod, enumName: 'AnalyticsPeriod' })
  period: AnalyticsPeriod;

  @ApiProperty({ type: String, format: 'date' })
  from: string;

  @ApiProperty({ type: String, format: 'date', description: 'Included' })
  to: string;

  @ApiProperty({
    type: String,
    format: 'date',
    nullable: true,
    description: 'What it is compared with; null: all the time',
  })
  previousFrom: string | null;

  @ApiProperty({
    type: String,
    format: 'date',
    nullable: true,
    description: 'Included',
  })
  previousTo: string | null;

  static fromRange(range: AnalyticsRange): PlatformAnalyticsPeriodDto {
    return Object.assign(new PlatformAnalyticsPeriodDto(), {
      period: range.period,
      from: range.firstDay,
      to: range.lastDay,
      previousFrom: range.previous?.firstDay ?? null,
      previousTo: range.previous?.lastDay ?? null,
    });
  }
}
