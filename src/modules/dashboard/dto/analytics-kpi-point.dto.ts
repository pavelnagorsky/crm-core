import { ApiProperty } from '@nestjs/swagger';
import { AnalyticsSeriesPoint } from '../interfaces/analytics-series-point.interface.js';

export class AnalyticsKpiPointDto {
  @ApiProperty({ type: String, format: 'date-time', description: 'Inclusive' })
  from: string;

  @ApiProperty({ type: String, format: 'date-time', description: 'Exclusive' })
  to: string;

  @ApiProperty({ type: Number })
  value: number;

  static fromPoint(point: AnalyticsSeriesPoint): AnalyticsKpiPointDto {
    return {
      from: point.from.toISOString(),
      to: point.to.toISOString(),
      value: point.value,
    };
  }
}
