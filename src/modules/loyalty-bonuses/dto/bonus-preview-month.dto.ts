import { ApiProperty } from '@nestjs/swagger';
import { ApiPrice } from '../../../shared/decorators/api-decimal.decorator.js';
import { MoneyUtils } from '../../../shared/money/money.utils.js';
import { BonusPreviewMonth } from '../interfaces/bonus-preview-month.interface.js';

export class BonusPreviewMonthDto {
  @ApiProperty({
    type: String,
    example: '2026-11',
    description: 'The last full month in the brand timezone (YYYY-MM).',
  })
  month: string;

  @ApiProperty({ type: Number, description: 'Completed visits of clients.' })
  visitsCount: number;

  @ApiPrice({
    description:
      'Money for services of visits and sales, without certificates and abonements.',
  })
  servicesAmount: string;

  @ApiPrice({ description: 'Money for products.' })
  productsAmount: string;

  @ApiPrice({ description: 'Money for sold certificates and abonements.' })
  prepaidAmount: string;

  @ApiProperty({
    type: Number,
    description: 'Clients whose first completed visit in the brand is in this month.',
  })
  newClientsCount: number;

  static from(month: BonusPreviewMonth): BonusPreviewMonthDto {
    const dto = new BonusPreviewMonthDto();
    dto.month = month.month;
    dto.visitsCount = month.visitsCount;
    dto.servicesAmount = MoneyUtils.format(month.servicesAmount);
    dto.productsAmount = MoneyUtils.format(month.productsAmount);
    dto.prepaidAmount = MoneyUtils.format(month.prepaidAmount);
    dto.newClientsCount = month.newClientsCount;
    return dto;
  }
}
