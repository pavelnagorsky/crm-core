import { ApiProperty } from '@nestjs/swagger';

export class AnalyticsStaffRowDto {
  @ApiProperty({ type: String, format: 'uuid' })
  staffId: string;

  @ApiProperty({ type: String })
  name: string;

  @ApiProperty({ type: Number, description: 'Services in completed visits plus the products the master sold' })
  revenue: number;

  @ApiProperty({ type: Number, nullable: true, description: 'Against the previous period; null without comparison or without a previous value' })
  revenueDeltaPct: number | null;

  @ApiProperty({ type: Number, description: 'Completed visits with a service of the master' })
  visits: number;

  @ApiProperty({ type: Number, description: 'Revenue per visit, 0 without visits' })
  avgCheck: number;

  @ApiProperty({ type: Number, nullable: true, description: 'Booked share of the working time, percent; null without working time' })
  occupancyPct: number | null;

  @ApiProperty({ type: Number, description: 'Clients whose first visit in the brand had a service of the master' })
  newClients: number;

  @ApiProperty({ type: Number, description: 'Share of clients who had a visit with the master before the period, percent' })
  repeatPct: number;

  @ApiProperty({ type: Number, description: 'Cancelled bookings and no-shows' })
  cancelNoShowCount: number;

  @ApiProperty({ type: Number, description: 'Their share of completed, cancelled and no-show bookings, percent' })
  cancelNoShowPct: number;

  @ApiProperty({ type: Number, nullable: true, description: 'All-time average; null until there are enough reviews' })
  rating: number | null;
}
