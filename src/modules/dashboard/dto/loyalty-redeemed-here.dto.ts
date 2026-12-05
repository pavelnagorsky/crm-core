import { ApiProperty } from '@nestjs/swagger';
import { AbonementRedeemedHereDto } from './abonement-redeemed-here.dto.js';
import { CertificateRedeemedHereDto } from './certificate-redeemed-here.dto.js';

/** What was taken at this location in the period, whoever sold it. */
export class LoyaltyRedeemedHereDto {
  @ApiProperty({ type: () => CertificateRedeemedHereDto })
  certificate: CertificateRedeemedHereDto;

  @ApiProperty({ type: () => AbonementRedeemedHereDto })
  abonement: AbonementRedeemedHereDto;
}
