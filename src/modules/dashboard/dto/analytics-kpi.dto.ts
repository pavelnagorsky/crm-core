import { ApiProperty } from '@nestjs/swagger';
import { MetricUnit } from '../enums/metric-unit.enum.js';
import { AnalyticsKpiPointDto } from './analytics-kpi-point.dto.js';

/** One number of an analytics tab with its previous period and the series behind the chart. Shared by every tab. */
export class AnalyticsKpiDto {
  @ApiProperty({ enum: MetricUnit })
  unit: MetricUnit;

  @ApiProperty({
    type: Number,
    description: 'Money has two decimals, percent one, counts are whole',
  })
  value: number;

  @ApiProperty({
    type: Number,
    nullable: true,
    description: 'Null when the comparison is off',
  })
  previous: number | null;

  @ApiProperty({
    type: Number,
    nullable: true,
    description: 'Null when there is no previous period value to divide by',
  })
  deltaPct: number | null;

  @ApiProperty({ type: Boolean })
  higherIsBetter: boolean;

  @ApiProperty({ type: [AnalyticsKpiPointDto] })
  points: AnalyticsKpiPointDto[];

  @ApiProperty({
    type: [AnalyticsKpiPointDto],
    description: 'Previous period buckets, matched to `points` by index',
  })
  previousPoints: AnalyticsKpiPointDto[];
}
