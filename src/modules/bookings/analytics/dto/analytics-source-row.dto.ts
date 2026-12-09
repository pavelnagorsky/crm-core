import { ApiProperty } from '@nestjs/swagger';
import { TrafficSource } from '../../../booking-traffic/enums/traffic-source.enum.js';

export class AnalyticsSourceRowDto {
  @ApiProperty({ enum: TrafficSource, nullable: true, description: 'Null: bookings without a source' })
  source: TrafficSource | null;

  @ApiProperty({ type: Number, nullable: true, description: 'Null for bookings without a source' })
  views: number | null;

  @ApiProperty({ type: Number, description: 'Bookings made in the period' })
  bookings: number;

  @ApiProperty({ type: Number, nullable: true, description: 'Online bookings per view; null without views or with fewer views than bookings' })
  conversionPct: number | null;

  @ApiProperty({ type: Number, description: 'Completed visits' })
  came: number;

  @ApiProperty({ type: Number, description: 'Money of the completed visits' })
  revenue: number;

  @ApiProperty({ type: Number })
  newClients: number;
}
