import { ApiProperty } from '@nestjs/swagger';

export class AnalyticsClientsBucketDto {
  @ApiProperty({ type: String, format: 'date-time', description: 'Inclusive' })
  from: string;

  @ApiProperty({ type: String, format: 'date-time', description: 'Exclusive' })
  to: string;

  @ApiProperty({ type: Number, description: 'Clients on their first visit in the brand' })
  newClients: number;

  @ApiProperty({ type: Number, description: 'Clients of the bucket who were not on their first visit in the brand' })
  returningClients: number;

  @ApiProperty({
    type: Number,
    nullable: true,
    description: 'All clients of the matching bucket of the previous period; null when the comparison is off',
  })
  previousTotal: number | null;
}
