import { ApiProperty } from '@nestjs/swagger';

export class PublicLoyaltyBonusDto {
  @ApiProperty({ type: Number, description: 'Whole bonuses; 1 bonus = 1 unit of the currency.' })
  balance: number;

  @ApiProperty({ type: String, format: 'date', nullable: true, description: 'The day the balance burns without visits.' })
  burnOn: string | null;
}
