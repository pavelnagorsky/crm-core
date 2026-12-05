import { ApiProperty } from '@nestjs/swagger';

/** A freeze of an abonement. */
export class AbonementFreezeItemDto {
  @ApiProperty({ type: String, format: 'uuid' })
  id: string;

  @ApiProperty({ type: String, format: 'date' })
  startDate: string;

  @ApiProperty({ type: String, format: 'date', description: 'Inclusive.' })
  endDate: string;

  @ApiProperty({ type: Number, description: 'After an early end the days used; 0 - cancelled before it began.' })
  days: number;

  @ApiProperty({ type: String, nullable: true })
  reason: string | null;
}
