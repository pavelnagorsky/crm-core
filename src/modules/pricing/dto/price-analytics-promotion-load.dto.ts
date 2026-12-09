import { ApiProperty } from '@nestjs/swagger';
import { PriceAnalyticsPromotionLoad } from '../interfaces/price-analytics-promotion-load.interface.js';

export class PriceAnalyticsPromotionLoadDto {
  @ApiProperty({
    type: [Number],
    example: [2, 3],
    description: 'ISO weekdays 1-7 the promotion runs on.',
  })
  weekdays: number[];

  @ApiProperty({
    type: Number,
    example: 840,
    description: 'First minute of the day of its intervals.',
  })
  fromMinute: number;

  @ApiProperty({
    type: Number,
    example: 1080,
    description: 'Last minute of the day of its intervals.',
  })
  toMinute: number;

  @ApiProperty({
    type: Number,
    nullable: true,
    example: 35.5,
    description:
      'Booked share of those hours in the 4 weeks before the launch; null without working time.',
  })
  beforePct: number | null;

  @ApiProperty({
    type: Number,
    nullable: true,
    example: 52,
    description:
      'Booked share of those hours in the period; null without working time.',
  })
  afterPct: number | null;

  static fromLoad(
    load: PriceAnalyticsPromotionLoad,
  ): PriceAnalyticsPromotionLoadDto {
    const dto = new PriceAnalyticsPromotionLoadDto();
    dto.weekdays = load.weekdays;
    dto.fromMinute = load.fromMinute;
    dto.toMinute = load.toMinute;
    dto.beforePct = load.beforePct;
    dto.afterPct = load.afterPct;
    return dto;
  }
}
