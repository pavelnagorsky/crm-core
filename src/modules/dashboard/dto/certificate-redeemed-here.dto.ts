import { ApiProperty } from '@nestjs/swagger';
import { ApiPrice } from '../../../shared/decorators/api-decimal.decorator.js';
import { MoneyUtils } from '../../../shared/money/money.utils.js';
import { CertificateRedeemedHere } from '../../loyalty/interfaces/certificate-redeemed-here.interface.js';

export class CertificateRedeemedHereDto {
  @ApiPrice({
    description:
      'Paid by certificates at this location in the period, whoever sold them.',
  })
  amount: string;

  @ApiProperty({
    type: Number,
    description: 'Certificate payments of the period that were not cancelled.',
  })
  paymentsCount: number;

  static fromRedeemed(
    redeemed: CertificateRedeemedHere,
  ): CertificateRedeemedHereDto {
    return Object.assign(new CertificateRedeemedHereDto(), {
      amount: MoneyUtils.format(redeemed.amount),
      paymentsCount: redeemed.paymentsCount,
    });
  }
}
