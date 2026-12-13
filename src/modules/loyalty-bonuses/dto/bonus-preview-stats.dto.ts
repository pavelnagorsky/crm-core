import { ApiProperty } from '@nestjs/swagger';
import { ApiPrice } from '../../../shared/decorators/api-decimal.decorator.js';
import { MoneyUtils } from '../../../shared/money/money.utils.js';
import { BonusPreviewStats } from '../interfaces/bonus-preview-stats.interface.js';
import { BonusPreviewMonthDto } from './bonus-preview-month.dto.js';

export class BonusPreviewStatsDto {
  @ApiProperty({ type: String, description: 'Currency of the brand locations.' })
  currency: string;

  @ApiPrice({
    nullable: true,
    description:
      'Money per visit over the last 3 full months, certificates and bonuses taken off; null - no visits.',
  })
  averageCheck: string | null;

  @ApiProperty({
    type: Number,
    nullable: true,
    minimum: 0,
    maximum: 1,
    description: 'Share of services in that money (0.8 - services 80%); null with averageCheck.',
  })
  servicesShare: number | null;

  @ApiProperty({
    type: Number,
    nullable: true,
    minimum: 0,
    maximum: 1,
    description: '1 - servicesShare.',
  })
  productsShare: number | null;

  @ApiProperty({
    type: BonusPreviewMonthDto,
    nullable: true,
    description: 'null - the month has neither visits nor sales.',
  })
  lastMonth: BonusPreviewMonthDto | null;

  static from(stats: BonusPreviewStats): BonusPreviewStatsDto {
    const dto = new BonusPreviewStatsDto();
    dto.currency = stats.currency;
    dto.averageCheck = stats.averageCheck
      ? MoneyUtils.format(stats.averageCheck)
      : null;
    dto.servicesShare = stats.servicesShare;
    dto.productsShare = stats.productsShare;
    dto.lastMonth = stats.lastMonth
      ? BonusPreviewMonthDto.from(stats.lastMonth)
      : null;
    return dto;
  }
}
