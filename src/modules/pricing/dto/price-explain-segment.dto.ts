import { ApiProperty } from '@nestjs/swagger';
import { ApiPrice } from '../../../shared/decorators/api-decimal.decorator.js';
import { PricedSegment } from '../engine/interfaces/priced-segment.interface.js';
import { minorToApi } from '../rules/pricing-money.rules.js';

/** A part of an hourly line with one price of an hour (docs/resources-rental-tech.md, 5.2). */
export class PriceExplainSegmentDto {
  @ApiProperty({
    type: String,
    example: '2026-12-16',
    description: 'Local date.',
  })
  date: string;

  @ApiProperty({
    type: Number,
    example: 1080,
    description: 'Local start, minutes from midnight.',
  })
  startMinute: number;

  @ApiProperty({ type: Number, example: 60 })
  minutes: number;

  @ApiPrice({ description: 'Price of an hour with the staff member.' })
  hourPrice: string;

  @ApiPrice({
    description:
      'Extra of an hour for guests over the included ones; 0.00 without them.',
  })
  extraHourPrice: string;

  @ApiPrice({
    description:
      'Price of an hour with the guests and the surcharges of this part.',
  })
  rate: string;

  @ApiProperty({
    type: String,
    isArray: true,
    description: 'Surcharges of this part, display order.',
  })
  ruleIds: string[];

  static fromSegment(segment: PricedSegment): PriceExplainSegmentDto {
    const dto = new PriceExplainSegmentDto();
    dto.date = segment.date;
    // The check always has a time: every segment starts at a minute.
    dto.startMinute = segment.startMinute ?? 0;
    dto.minutes = segment.minutes;
    dto.hourPrice = minorToApi(segment.hourPrice);
    dto.extraHourPrice = minorToApi(segment.extraHourPrice);
    dto.rate = minorToApi(segment.rate);
    dto.ruleIds = segment.ruleIds;
    return dto;
  }
}
