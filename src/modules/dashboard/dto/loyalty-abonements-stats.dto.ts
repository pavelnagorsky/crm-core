import { ApiProperty } from '@nestjs/swagger';
import { LoyaltyPopularTemplateDto } from './loyalty-popular-template.dto.js';

export class LoyaltyAbonementsStatsDto {
  @ApiProperty({ type: Number })
  soldCount: number;

  @ApiProperty({ type: Number })
  soldAmount: number;

  @ApiProperty({ type: Number, description: 'Visits taken at the location, any abonement.' })
  visitsHere: number;

  @ApiProperty({ type: Number, description: 'Money value of those visits.' })
  visitsValue: number;

  @ApiProperty({ type: () => LoyaltyPopularTemplateDto, nullable: true })
  popularTemplate: LoyaltyPopularTemplateDto | null;

  @ApiProperty({ type: Number, description: 'Visits left on the active abonements sold at the location, now.' })
  visitsLeft: number;

  @ApiProperty({ type: Number })
  clientsWithVisitsLeft: number;
}
