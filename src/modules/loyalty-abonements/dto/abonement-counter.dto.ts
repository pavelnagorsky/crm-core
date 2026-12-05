import { ApiProperty } from '@nestjs/swagger';

/** A counter of an abonement: the only one with SHARED, one per service line with PER_SERVICE. */
export class AbonementCounterDto {
  @ApiProperty({ type: String, format: 'uuid' })
  id: string;

  @ApiProperty({ type: String })
  title: string;

  @ApiProperty({ type: Number })
  initialVisits: number;

  @ApiProperty({ type: Number })
  balance: number;

  @ApiProperty({ type: Number, description: 'Held by bookings; free = balance - reserved.' })
  reserved: number;

  @ApiProperty({ type: String, example: '45.00' })
  visitPrice: string;
}
