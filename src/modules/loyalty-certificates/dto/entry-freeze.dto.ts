import { ApiProperty } from '@nestjs/swagger';

/** The freeze of a FREEZE line, as it is now (after an early end, its actual days). */
export class EntryFreezeDto {
  @ApiProperty({ type: String, format: 'date' })
  startDate: string;

  @ApiProperty({ type: String, format: 'date' })
  endDate: string;

  @ApiProperty({ type: Number, description: '0 for a freeze cancelled before it began.' })
  days: number;
}
