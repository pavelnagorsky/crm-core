import { ApiProperty } from '@nestjs/swagger';
import { ApiPrice } from '../../../shared/decorators/api-decimal.decorator.js';
import { MoneyUtils } from '../../../shared/money/money.utils.js';
import { CertificatePricingLine } from '../interfaces/certificate-pricing-line.interface.js';

/** A certificate of POST orders/pricing, in the order of the request. */
export class CertificatePricingLineDto {
  @ApiProperty({ type: String, format: 'uuid' })
  templateId: string;

  @ApiProperty({ type: String, description: 'Template name: the line title.' })
  title: string;

  @ApiPrice({ description: 'Nominal: list price, price and line total at once.' })
  amount: string;

  @ApiProperty({ type: String, format: 'uuid', nullable: true })
  sellerStaffId: string | null;

  static from(line: CertificatePricingLine): CertificatePricingLineDto {
    return Object.assign(new CertificatePricingLineDto(), {
      templateId: line.templateId,
      title: line.title,
      amount: MoneyUtils.format(line.amount),
      sellerStaffId: line.sellerStaffId,
    });
  }
}
