import { ApiProperty } from '@nestjs/swagger';
import { ApiPrice } from '../../../shared/decorators/api-decimal.decorator.js';
import { MoneyUtils } from '../../../shared/money/money.utils.js';
import { AbonementPricingLine } from '../interfaces/abonement-pricing-line.interface.js';

/** An abonement of POST orders/pricing, in the order of the request. */
export class AbonementPricingLineDto {
  @ApiProperty({ type: String, format: 'uuid' })
  templateId: string;

  @ApiProperty({ type: String, description: 'Template name: the line title.' })
  title: string;

  @ApiPrice({
    description: 'Template price: list price, price and line total at once.',
  })
  amount: string;

  @ApiProperty({ type: String, format: 'uuid', nullable: true })
  sellerStaffId: string | null;

  static from(line: AbonementPricingLine): AbonementPricingLineDto {
    return Object.assign(new AbonementPricingLineDto(), {
      templateId: line.templateId,
      title: line.title,
      amount: MoneyUtils.format(line.amount),
      sellerStaffId: line.sellerStaffId,
    });
  }
}
