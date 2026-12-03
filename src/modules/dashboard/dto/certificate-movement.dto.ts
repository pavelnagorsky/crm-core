import { ApiPrice } from '../../../shared/decorators/api-decimal.decorator.js';
import { MoneyUtils } from '../../../shared/money/money.utils.js';
import { CertificateMovement } from '../../loyalty/interfaces/certificate-movement.interface.js';

/** Balance of the certificates sold at the location: opening + sold - redeemed - expired - voided = closing. */
export class CertificateMovementDto {
  @ApiPrice({ description: 'Balance at the start of the period.' })
  opening: string;

  @ApiPrice({ description: 'ISSUE lines in the period.' })
  sold: string;

  @ApiPrice({
    description:
      'REDEEM - REDEEM_REVERSAL - REFUND: paid by these certificates, at any location.',
  })
  redeemed: string;

  @ApiPrice({
    description: 'EXPIRE - EXTEND with an amount (a returned burnt balance).',
  })
  expired: string;

  @ApiPrice({
    description: 'VOID lines, except sales voided as a whole.',
  })
  voided: string;

  @ApiPrice({ description: 'Balance at the end of the period.' })
  closing: string;

  static fromMovement(movement: CertificateMovement): CertificateMovementDto {
    return Object.assign(new CertificateMovementDto(), {
      opening: MoneyUtils.format(movement.opening),
      sold: MoneyUtils.format(movement.sold),
      redeemed: MoneyUtils.format(movement.redeemed),
      expired: MoneyUtils.format(movement.expired),
      voided: MoneyUtils.format(movement.voided),
      closing: MoneyUtils.format(movement.closing),
    });
  }
}
