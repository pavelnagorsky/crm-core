import { ApiProperty } from '@nestjs/swagger';

export class LoyaltyWeekDto {
  @ApiProperty({ type: String, format: 'date-time', description: 'Inclusive' })
  from: string;

  @ApiProperty({ type: String, format: 'date-time', description: 'Exclusive' })
  to: string;

  @ApiProperty({ type: Number, description: 'Certificates and abonements sold, in money.' })
  sold: number;

  @ApiProperty({ type: Number, description: 'Redeemed at the location, in money.' })
  redeemed: number;

  @ApiProperty({ type: Number, nullable: true, description: 'The same week of the previous period; null when the comparison is off.' })
  previousSold: number | null;

  @ApiProperty({ type: Number, nullable: true })
  previousRedeemed: number | null;
}
