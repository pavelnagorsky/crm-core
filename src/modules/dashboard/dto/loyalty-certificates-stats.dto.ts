import { ApiProperty } from '@nestjs/swagger';
import { LoyaltyPopularNominalDto } from './loyalty-popular-nominal.dto.js';

export class LoyaltyCertificatesStatsDto {
  @ApiProperty({ type: Number })
  soldCount: number;

  @ApiProperty({ type: Number })
  soldAmount: number;

  @ApiProperty({ type: Number, description: 'Paid by certificates at the location, whoever sold them.' })
  redeemedHere: number;

  @ApiProperty({ type: Number, nullable: true, description: 'Average nominal; null without sales.' })
  avgNominal: number | null;

  @ApiProperty({ type: () => LoyaltyPopularNominalDto, nullable: true })
  popularNominal: LoyaltyPopularNominalDto | null;
}
