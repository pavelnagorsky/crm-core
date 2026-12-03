import { ApiProperty } from '@nestjs/swagger';
import { PublicLoyaltyCertificateDto } from './public-loyalty-certificate.dto.js';

/** Personal loyalty of the confirmed phone; later stages add bonuses, the level and abonements. */
export class PublicLoyaltyMeDto {
  @ApiProperty({
    type: () => PublicLoyaltyCertificateDto,
    isArray: true,
    description:
      'ACTIVE certificates linked to the brand client with this phone and valid at the location, soonest expiry first',
  })
  certificates: PublicLoyaltyCertificateDto[];
}
