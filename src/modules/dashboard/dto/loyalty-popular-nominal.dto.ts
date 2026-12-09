import { ApiProperty } from '@nestjs/swagger';

export class LoyaltyPopularNominalDto {
  @ApiProperty({ type: Number, example: 100 })
  amount: number;

  @ApiProperty({ type: Number, example: 8 })
  count: number;

  @ApiProperty({ type: Number, example: 12, description: 'Certificates sold in the period.' })
  of: number;
}
