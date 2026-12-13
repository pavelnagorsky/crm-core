import { ApiProperty } from '@nestjs/swagger';

export class BonusAmountClientsDto {
  @ApiProperty({ type: Number, description: 'Whole bonuses.' })
  amount: number;

  @ApiProperty({ type: Number })
  clients: number;
}
