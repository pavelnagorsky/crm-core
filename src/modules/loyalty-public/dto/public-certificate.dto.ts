import { ApiProperty } from '@nestjs/swagger';
import { ApiPrice } from '../../../shared/decorators/api-decimal.decorator.js';
import { LoyaltyAccountStatus } from '../../loyalty/enums/loyalty-account-status.enum.js';
import { PublicCertificateBrandDto } from './public-certificate-brand.dto.js';
import { PublicCertificateLocationDto } from './public-certificate-location.dto.js';

/** The certificate page opened by its link: whoever holds the link sees the certificate. */
export class PublicCertificateDto {
  @ApiProperty({ type: String, example: 'K7M-4QX2' })
  code: string;

  @ApiProperty({ type: String })
  name: string;

  @ApiProperty({
    enum: LoyaltyAccountStatus,
    enumName: 'LoyaltyAccountStatus',
    description:
      'EXPIRED also when the last day has passed and the hourly job has not run yet',
  })
  status: LoyaltyAccountStatus;

  @ApiProperty({ type: Boolean })
  expiringSoon: boolean;

  @ApiPrice()
  initialAmount: string;

  @ApiPrice()
  balance: string;

  @ApiProperty({ type: String, example: 'BYN' })
  currency: string;

  @ApiProperty({
    type: String,
    example: '2027-05-24',
    description: 'Last day of the certificate, inclusive (YYYY-MM-DD)',
  })
  validUntil: string;

  @ApiProperty({ type: Boolean })
  forServices: boolean;

  @ApiProperty({ type: Boolean })
  forProducts: boolean;

  @ApiProperty({ type: String })
  terms: string;

  @ApiProperty({ type: () => PublicCertificateBrandDto })
  brand: PublicCertificateBrandDto;

  @ApiProperty({
    type: () => PublicCertificateLocationDto,
    isArray: true,
    description: 'Active locations where the certificate is valid',
  })
  locations: PublicCertificateLocationDto[];
}
