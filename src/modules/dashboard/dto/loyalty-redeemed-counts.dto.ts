import { ApiProperty } from '@nestjs/swagger';

export class LoyaltyRedeemedCountsDto {
  @ApiProperty({
    type: Number,
    example: 9,
    description: 'Payments by certificates at the location.',
  })
  payments: number;

  @ApiProperty({
    type: Number,
    example: 21,
    description: 'Visits taken from abonements at the location.',
  })
  visits: number;
}
