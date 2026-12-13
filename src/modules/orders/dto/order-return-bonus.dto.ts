import { ApiProperty } from '@nestjs/swagger';

/** The bonus line of the return window (docs/loyalty-stage2-api.md, section 3, «Окно возврата»). */
export class OrderReturnBonusDto {
  @ApiProperty({ type: Number, description: 'How much the accrual for the purchase goes down, whole bonuses.' })
  remove: number;

  @ApiProperty({
    type: Number,
    description: 'min(remove, balance with the bonuses this refund gives back): what is taken off the account in fact.',
  })
  removable: number;
}
