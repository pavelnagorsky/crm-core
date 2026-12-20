import { ApiProperty } from '@nestjs/swagger';

export class PublicGroupSessionDateDto {
  @ApiProperty({
    type: String,
    format: 'date',
    description: 'YYYY-MM-DD in the location timezone',
  })
  date: string;

  @ApiProperty({
    type: Boolean,
    description: 'Some session of the day has a free seat',
  })
  hasSeats: boolean;
}
