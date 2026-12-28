import { ApiProperty } from '@nestjs/swagger';
import { ApiPrice } from '../../../shared/decorators/api-decimal.decorator.js';
import { MoneyUtils } from '../../../shared/money/money.utils.js';
import { TimeUtils } from '../../../shared/time/time.utils.js';
import { LoyaltyAccountWithLocations } from '../../loyalty/interfaces/loyalty-account-with-locations.interface.js';
import { Sold } from '../../loyalty/interfaces/sold.interface.js';
import { formatCertificateCode } from '../../loyalty/rules/certificate-code.rules.js';
import { certificateValidUntilOf } from '../../loyalty/rules/certificate-columns.rules.js';
import { isAccountExpiringSoon } from '../../loyalty/rules/certificate-validity.rules.js';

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

  static fromAccount(
    account: Sold<LoyaltyAccountWithLocations>,
    code: string,
    now: Date,
  ): PublicLoyaltyCertificateDto {
    return {
      code: formatCertificateCode(code),
      name: account.name,
      balance: MoneyUtils.format(account.balance),
      initialAmount: MoneyUtils.format(account.initialAmount),
      currency: account.currency,
      validUntil: TimeUtils.dateOnlyStr(certificateValidUntilOf(account)),
      expiringSoon: isAccountExpiringSoon(account, now),
    };
  }
}
