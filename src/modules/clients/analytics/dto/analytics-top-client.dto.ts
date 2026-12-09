import { ApiProperty } from '@nestjs/swagger';

export class AnalyticsTopClientDto {
  @ApiProperty({ type: String, format: 'uuid' })
  clientId: string;

  @ApiProperty({ type: String })
  name: string;

  @ApiProperty({ type: Number })
  visits: number;

  @ApiProperty({ type: Number, description: 'Visits and product purchases of the period; no certificates or abonements' })
  amount: number;

  @ApiProperty({ type: String, format: 'date-time' })
  lastVisitAt: string;

  @ApiProperty({ type: String, nullable: true, description: 'The master the client\'s visits of the period were mostly with' })
  favouriteStaffName: string | null;
}
