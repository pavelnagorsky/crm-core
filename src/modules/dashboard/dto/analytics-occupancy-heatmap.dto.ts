import { ApiProperty } from '@nestjs/swagger';
import { AnalyticsHeatmapRowDto } from './analytics-heatmap-row.dto.js';

export class AnalyticsOccupancyHeatmapDto {
  @ApiProperty({ type: [Number], description: 'Hours somebody works at on some weekday' })
  hours: number[];

  @ApiProperty({ type: [AnalyticsHeatmapRowDto], description: 'Monday to Sunday' })
  rows: AnalyticsHeatmapRowDto[];
}
