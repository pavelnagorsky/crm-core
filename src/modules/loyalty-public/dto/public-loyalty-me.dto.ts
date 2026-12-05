import { ApiProperty } from '@nestjs/swagger';
import { PublicLoyaltyAbonementDto } from './public-loyalty-abonement.dto.js';
import { PublicLoyaltyCertificateDto } from './public-loyalty-certificate.dto.js';

/** Personal loyalty of the confirmed phone; the next stage adds bonuses and the level. */
export class PublicLoyaltyMeDto {
  @ApiProperty({
    type: () => PublicLoyaltyCertificateDto,
    isArray: true,
    description:
      'ACTIVE certificates linked to the brand client with this phone and valid at the location, soonest expiry first',
  })
  certificates: PublicLoyaltyCertificateDto[];

  @ApiProperty({
    type: () => PublicLoyaltyAbonementDto,
    isArray: true,
    description:
      'ACTIVE abonements of the brand client with this phone that work at the location, soonest last day first',
  })
  abonements: PublicLoyaltyAbonementDto[];
}
