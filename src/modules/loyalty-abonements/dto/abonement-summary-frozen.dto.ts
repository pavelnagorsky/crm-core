import { ApiProperty } from '@nestjs/swagger';

export class AbonementSummaryFrozenDto {
  @ApiProperty({ type: Number, description: 'ACTIVE with a freeze over today.' })
  count: number;
}
