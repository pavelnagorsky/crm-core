import { ApiProperty } from '@nestjs/swagger';

export class AbonementSummaryActiveDto {
  @ApiProperty({ type: Number })
  count: number;

  @ApiProperty({ type: Number, description: 'Of them, the term has not started.' })
  notStarted: number;
}
