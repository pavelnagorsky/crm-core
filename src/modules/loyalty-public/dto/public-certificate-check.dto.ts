import { certificateValidUntilOf } from '../../loyalty/rules/certificate-columns.rules.js';
import { ApiProperty } from '@nestjs/swagger';
import { ApiPrice } from '../../../shared/decorators/api-decimal.decorator.js';
import { MoneyUtils } from '../../../shared/money/money.utils.js';
import { TimeUtils } from '../../../shared/time/time.utils.js';
import { PublicCertificateStatus } from '../../loyalty/enums/public-certificate-status.enum.js';
import { PublicCertificateCheck } from '../../loyalty/interfaces/public-certificate-check.interface.js';

/** What a guest learns of a typed code: no client, no serial number. */
export class PublicCertificateCheckDto {
  @ApiProperty({
    enum: PublicCertificateStatus,
    enumName: 'PublicCertificateStatus',
  })
  status: PublicCertificateStatus;

  @ApiPrice()
  balance: string;

  @ApiPrice()
  initialAmount: string;

  @ApiProperty({ type: String, example: 'BYN' })
  currency: string;

  @ApiProperty({
    type: String,
    example: '2027-05-24',
    description: 'Last day of the certificate, inclusive (YYYY-MM-DD)',
  })
  validUntil: string;

  static fromCheck(
    this: void,
    check: PublicCertificateCheck,
  ): PublicCertificateCheckDto {
    const { account, status } = check;
    return {
      status,
      balance: MoneyUtils.format(account.balance),
      initialAmount: MoneyUtils.format(account.initialAmount),
      currency: account.currency,
      validUntil: TimeUtils.dateOnlyStr(certificateValidUntilOf(account)),
    };
  }
}
