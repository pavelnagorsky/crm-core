import { ApiPrice } from '../../../shared/decorators/api-decimal.decorator.js';
import { MoneyUtils } from '../../../shared/money/money.utils.js';
import { CertificateMovement } from '../../loyalty/interfaces/certificate-movement.interface.js';

/** Balance of the certificates or abonements sold at the location: opening + sold - redeemed - expired - voided - refunded = closing. */
export class LoyaltyMovementDto {
  @ApiPrice({ description: 'Balance at the start of the period.' })
  opening: string;

  @ApiPrice({ description: 'ISSUE lines in the period.' })
  sold: string;

  @ApiPrice({
    description:
      'Certificates: REDEEM - REDEEM_REVERSAL - REFUND, paid by them at any location. Abonements: VISIT, VISIT_REVERSAL and WRITE_OFF by value, visits taken at any location.',
  })
  redeemed: string;

  @ApiPrice({
    description: 'EXPIRE - EXTEND with an amount (a returned burnt balance).',
  })
  expired: string;

  @ApiPrice({
    description:
      'Left with the salon at a void: VOID lines minus what was paid back, except sales voided as a whole.',
  })
  voided: string;

  @ApiPrice({
    description:
      'Paid back at a void (refundAmount), at most the balance each account had left: an abonement refunded more than its value left counts its value left here.',
  })
  refunded: string;

  @ApiPrice({ description: 'Balance at the end of the period.' })
  closing: string;

  static fromMovement(movement: CertificateMovement): LoyaltyMovementDto {
    return Object.assign(new LoyaltyMovementDto(), {
      opening: MoneyUtils.format(movement.opening),
      sold: MoneyUtils.format(movement.sold),
      redeemed: MoneyUtils.format(movement.redeemed),
      expired: MoneyUtils.format(movement.expired),
      voided: MoneyUtils.format(movement.voided),
      refunded: MoneyUtils.format(movement.refunded),
      closing: MoneyUtils.format(movement.closing),
    });
  }
}
