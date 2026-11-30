import { ApiProperty } from '@nestjs/swagger';
import { MoneyUtils } from '../../../../shared/money/money.utils.js';
import { ClientMoneyStats } from '../interfaces/client-money-stats.interface.js';

export class ClientMoneyDto {
  @ApiProperty({ type: String, example: 'BYN' })
  currency: string;

  @ApiProperty({
    type: String,
    example: '145.00',
    description:
      'Services and products of completed visits plus sales, returns deducted. What is unpaid is included',
  })
  total: string;

  @ApiProperty({ type: String, description: 'Services of completed visits' })
  services: string;

  @ApiProperty({
    type: String,
    description: 'Products of completed visits and sales, returns deducted',
  })
  products: string;

  @ApiProperty({
    type: String,
    nullable: true,
    description:
      'Services and visit products per completed visit, to the cent. Null without visits',
  })
  averageVisit: string | null;

  @ApiProperty({
    type: String,
    description:
      'discountTotal of the lines without their own price, returns not deducted',
  })
  discounts: string;

  @ApiProperty({ type: Number })
  discountedVisits: number;

  @ApiProperty({ type: Number })
  discountedSales: number;

  @ApiProperty({ type: String, description: 'Posted product returns' })
  returns: string;

  @ApiProperty({ type: Number, description: 'Returned product lines' })
  returnsCount: number;

  @ApiProperty({
    type: String,
    description:
      'Due minus paid of visits and sales in the payment states NOT_SPECIFIED and UNDERPAID',
  })
  unpaid: string;

  @ApiProperty({ type: Number })
  unpaidCount: number;

  static fromStats(stats: ClientMoneyStats): ClientMoneyDto {
    return Object.assign(new ClientMoneyDto(), {
      currency: stats.currency,
      total: MoneyUtils.format(stats.total),
      services: MoneyUtils.format(stats.services),
      products: MoneyUtils.format(stats.products),
      averageVisit: stats.averageVisit
        ? MoneyUtils.format(stats.averageVisit)
        : null,
      discounts: MoneyUtils.format(stats.discounts),
      discountedVisits: stats.discountedVisits,
      discountedSales: stats.discountedSales,
      returns: MoneyUtils.format(stats.returns),
      returnsCount: stats.returnsCount,
      unpaid: MoneyUtils.format(stats.unpaid),
      unpaidCount: stats.unpaidCount,
    });
  }
}
