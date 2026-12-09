import { ApiProperty } from '@nestjs/swagger';

export class AnalyticsNoShowClientDto {
  @ApiProperty({ type: String, format: 'uuid' })
  clientId: string;

  @ApiProperty({ type: String, description: 'The name on the client\'s latest booking of the period' })
  name: string;

  @ApiProperty({ type: Number })
  noShows: number;

  @ApiProperty({ type: Number })
  cancellations: number;

  @ApiProperty({ type: Number, description: 'All the client\'s bookings of the period' })
  bookings: number;

  @ApiProperty({ type: String, format: 'date-time', nullable: true, description: 'Last completed visit ever' })
  lastVisitAt: string | null;
}
