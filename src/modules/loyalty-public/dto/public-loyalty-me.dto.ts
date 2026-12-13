import { ApiProperty } from '@nestjs/swagger';
import { PublicLoyaltyAbonementDto } from './public-loyalty-abonement.dto.js';
import { PublicLoyaltyBonusDto } from './public-loyalty-bonus.dto.js';
import { PublicLoyaltyCertificateDto } from './public-loyalty-certificate.dto.js';
import { PublicLoyaltyLevelDto } from './public-loyalty-level.dto.js';

/** Personal loyalty of the confirmed phone: certificates, abonements, bonuses and the level. */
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

  @ApiProperty({
    type: () => PublicLoyaltyBonusDto,
    nullable: true,
    description: 'Null: the bonus program is off. A client without bonuses has balance 0.',
  })
  bonus: PublicLoyaltyBonusDto | null;

  @ApiProperty({
    type: () => PublicLoyaltyLevelDto,
    nullable: true,
    description: 'Null: the program is off or has one level. The first level for a client without one.',
  })
  level: PublicLoyaltyLevelDto | null;
}
