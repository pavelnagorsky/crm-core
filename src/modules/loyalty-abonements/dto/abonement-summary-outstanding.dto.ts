import { ApiProperty } from '@nestjs/swagger';

/** Visits left on ACTIVE abonements and their money. */
export class AbonementSummaryOutstandingDto {
  @ApiProperty({ type: Number })
  visits: number;

  @ApiProperty({ type: String, example: '1350.00' })
  value: string;
}
