import { ApiProperty } from '@nestjs/swagger';
import { AnalyticsHeatmapCellDto } from './analytics-heatmap-cell.dto.js';

export class AnalyticsHeatmapRowDto {
  @ApiProperty({ type: Number, description: 'ISO weekday: 1 is Monday, 7 is Sunday' })
  weekday: number;

  @ApiProperty({ type: Boolean, description: 'Nobody works on this weekday' })
  closed: boolean;

  @ApiProperty({ type: [AnalyticsHeatmapCellDto], description: 'One cell per hour of `hours`' })
  cells: AnalyticsHeatmapCellDto[];
}
