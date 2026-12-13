import { ApiProperty } from '@nestjs/swagger';
import { MoneyUtils } from '../../../shared/money/money.utils.js';
import {
  CertificateSummaryTotal,
  CertificateSummaryView,
} from '../interfaces/certificate-summary-view.interface.js';

/** An amount and how many things it is made of. */
export class CertificateSummaryTotalDto {
  @ApiProperty({ type: String, example: '1200.00' })
  amount: string;

  @ApiProperty({ type: Number })
  count: number;

  static from(this: void, total: CertificateSummaryTotal): CertificateSummaryTotalDto {
    return { amount: MoneyUtils.format(total.amount), count: total.count };
  }
}

/** The four cards of the «Сертификаты» tab. */
export class CertificateSummaryDto {
  @ApiProperty({ type: String, example: 'BYN' })
  currency: string;

  @ApiProperty({
    type: () => CertificateSummaryTotalDto,
    description: 'Now, across the brand: ACTIVE with a balance above 0.',
  })
  outstanding: CertificateSummaryTotalDto;

  @ApiProperty({
    type: () => CertificateSummaryTotalDto,
    description: 'ISSUE in the period, sales that were voided not counted.',
  })
  sold: CertificateSummaryTotalDto;

  @ApiProperty({
    type: () => CertificateSummaryTotalDto,
    description:
      'Money paid back at the voids of the period (refundAmount of VOID); count is the certificates. Sales voided as a whole not counted.',
  })
  refunded: CertificateSummaryTotalDto;

  @ApiProperty({
    type: () => CertificateSummaryTotalDto,
    description: 'REDEEM minus REDEEM_REVERSAL minus REFUND in the period; count is payments.',
  })
  redeemed: CertificateSummaryTotalDto;

  @ApiProperty({
    type: () => CertificateSummaryTotalDto,
    description: 'EXPIRE in the period.',
  })
  expired: CertificateSummaryTotalDto;

  static fromView(this: void, view: CertificateSummaryView): CertificateSummaryDto {
    return {
      currency: view.currency,
      outstanding: CertificateSummaryTotalDto.from(view.outstanding),
      sold: CertificateSummaryTotalDto.from(view.sold),
      refunded: CertificateSummaryTotalDto.from(view.refunded),
      redeemed: CertificateSummaryTotalDto.from(view.redeemed),
      expired: CertificateSummaryTotalDto.from(view.expired),
    };
  }
}
