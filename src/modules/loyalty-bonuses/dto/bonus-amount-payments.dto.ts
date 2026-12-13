import { ApiProperty } from '@nestjs/swagger';

export class BonusAmountPaymentsDto {
  @ApiProperty({ type: Number, description: 'Whole bonuses, net of reversals and refunds.' })
  amount: number;

  @ApiProperty({ type: Number, description: 'Bonus payments not reversed.' })
  payments: number;
}
