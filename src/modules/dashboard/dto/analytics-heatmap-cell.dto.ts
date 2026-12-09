import { ApiProperty } from '@nestjs/swagger';

export class AnalyticsHeatmapCellDto {
  @ApiProperty({ type: Number, description: 'Local hour, 0-23' })
  hour: number;

  @ApiProperty({
    type: Number,
    nullable: true,
    description: 'Occupancy in percent; null when nobody works at that hour',
  })
  pct: number | null;
}
