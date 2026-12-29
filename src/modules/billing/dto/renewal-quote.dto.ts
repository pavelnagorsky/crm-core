import { ApiProperty } from '@nestjs/swagger';
import { ApiPrice } from '../../../shared/decorators/api-decimal.decorator.js';
import { MoneyUtils } from '../../../shared/money/money.utils.js';
import { RenewalQuote } from '../renewals/interfaces/renewal-quote.interface.js';

/** The next charge if it is paid with auto-renewal. */
export class RenewalQuoteDto {
  @ApiPrice({ description: 'Send it back as renewal.expectedAmount' })
  amount: string;

  @ApiProperty({ type: String, format: 'date-time' })
  nextChargeAt: Date;

  static of(quote: RenewalQuote | null): RenewalQuoteDto | null {
    return (
      quote &&
      Object.assign(new RenewalQuoteDto(), {
        amount: MoneyUtils.format(quote.amount),
        nextChargeAt: quote.chargeAt,
      })
    );
  }
}
