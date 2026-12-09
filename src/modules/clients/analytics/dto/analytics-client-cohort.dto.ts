import { ApiProperty } from '@nestjs/swagger';

export class AnalyticsClientCohortDto {
  @ApiProperty({ type: String, format: 'date-time', description: 'Start of the month, location clock' })
  month: string;

  @ApiProperty({ type: Number })
  newClients: number;

  @ApiProperty({ type: Number, nullable: true, description: 'Percent who came again within 30 days; null while the window is open' })
  returned30Pct: number | null;

  @ApiProperty({ type: Number, nullable: true })
  returned60Pct: number | null;

  @ApiProperty({ type: Number, nullable: true })
  returned90Pct: number | null;
}
