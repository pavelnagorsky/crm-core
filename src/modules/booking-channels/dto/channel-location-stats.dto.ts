import { ApiProperty } from '@nestjs/swagger';

export class ChannelLocationStatsDto {
  @ApiProperty({ type: String, format: 'uuid' })
  locationId: string;

  @ApiProperty({ type: Number, minimum: 0, description: 'All-time created bookings at this location' })
  bookings: number;
}
