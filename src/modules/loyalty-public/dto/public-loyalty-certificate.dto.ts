import { ApiProperty } from '@nestjs/swagger';
import { ApiPrice } from '../../../shared/decorators/api-decimal.decorator.js';

export class PublicLoyaltyCertificateDto {
  @ApiProperty({ type: String, example: 'K7M-4QX2' })
  code: string;

  @ApiProperty({ type: String })
  name: string;

  @ApiPrice()
  balance: string;

  @ApiPrice()
  initialAmount: string;

  @ApiProperty({ type: String, example: 'BYN' })
  currency: string;

  @ApiProperty({ type: String, example: '2027-05-24' })
  validUntil: string;

  @ApiProperty({ type: Boolean })
  expiringSoon: boolean;
}
