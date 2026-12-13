import { ApiProperty } from '@nestjs/swagger';

export class BonusSpentDto {
  @ApiProperty({ type: Number, description: 'Whole bonuses paid, net of reversals and refunds.' })
  amount: number;

  @ApiProperty({ type: Number, description: 'Bonus payments not reversed.' })
  payments: number;
}
