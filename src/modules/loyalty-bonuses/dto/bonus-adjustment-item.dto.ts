import { ApiProperty } from '@nestjs/swagger';

export class BonusAdjustmentItemDto {
  @ApiProperty({ type: String, format: 'uuid' })
  clientId: string;

  @ApiProperty({ type: Number, description: 'Bonuses added or taken in fact, unsigned' })
  amount: number;

  @ApiProperty({ type: Number, description: 'Balance after' })
  balance: number;
}
