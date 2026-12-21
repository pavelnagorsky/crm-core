import { ApiProperty } from '@nestjs/swagger';

export class LoyaltyPopularTemplateDto {
  @ApiProperty({ type: String, example: '5 haircuts' })
  name: string;

  @ApiProperty({ type: Number, example: 3 })
  count: number;

  @ApiProperty({ type: Number, example: 4, description: 'Abonements sold in the period.' })
  of: number;
}
